-- Umuganda sync — production schema (PostgreSQL 15+).
--
-- Exercised against a real PostgreSQL 16 container by `npm run test:postgres`
-- (server/test-postgres.mjs). That suite applies this file, performs writes
-- through umuganda_apply_write(), and checks:
--   * the chain bytes match the Node/client canonicalisation exactly;
--   * append-only enforcement rejects UPDATE/DELETE/TRUNCATE on `changes`;
--   * optimistic concurrency, idempotency and village scope behave as in
--     server/store.mjs;
--   * the integrity view reports the weakest attestation class per record.
--
-- The HTTP contract is identical to server/store.mjs (SQLite). Only the SQL
-- dialect changes. Deployment target: Postgres inside Rwanda, per proposal
-- §6.8. No foreign hyperscaler is involved.
--
-- [TBC: run once against RISA's managed Postgres 16 and record the version,
-- roles and backup policy — MINALOC platform owner]

BEGIN;

-- SHA-256 for the change chain and the in-database verifier.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS devices (
  id          TEXT PRIMARY KEY,
  first_seen  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Named officers (M4). Passwords are stored as scrypt hashes with a per-officer
-- salt. A production deployment puts officer identity behind MINALOC's identity
-- provider; this table is the reference implementation of the same contract.
CREATE TABLE IF NOT EXISTS officers (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN (
                  'village_official', 'sector_official',
                  'district_official', 'national_admin')),
  scope_level   TEXT NOT NULL CHECK (scope_level IN (
                  'village', 'sector', 'district', 'national')),
  scope_label   TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active', 'disabled')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Which villages an officer may read and write. A national administrator has
-- no rows here and is unscoped; every other role fails closed without a row.
CREATE TABLE IF NOT EXISTS officer_villages (
  officer_id  TEXT NOT NULL REFERENCES officers (id) ON DELETE CASCADE,
  village_id  TEXT NOT NULL,
  PRIMARY KEY (officer_id, village_id)
);

-- Opaque bearer sessions. Only the SHA-256 of the token is stored, and the
-- session is bound to the device that signed in. Two clocks apply: an absolute
-- expiry and an idle timeout.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  officer_id  TEXT NOT NULL REFERENCES officers (id) ON DELETE CASCADE,
  device_id   TEXT NOT NULL,
  issued_at   TIMESTAMPTZ NOT NULL,
  last_seen   TIMESTAMPTZ NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS sessions_officer_idx ON sessions (officer_id);

-- Current state, used only for optimistic concurrency checks. `village_id` is
-- what pull and push are scoped by; it is written on first acceptance and
-- preserved on later updates.
CREATE TABLE IF NOT EXISTS entities (
  entity      TEXT        NOT NULL,
  entity_id   TEXT        NOT NULL,
  payload     JSONB,
  hash        TEXT        NOT NULL,
  deleted     BOOLEAN     NOT NULL DEFAULT false,
  seq         BIGINT      NOT NULL,
  village_id  TEXT,
  PRIMARY KEY (entity, entity_id)
);

-- Append-only, hash-chained change log. This is the authoritative record.
--
-- The chain covers the authenticated actor as well as the content, so an
-- attribution cannot be rewritten without breaking verification. `actor_id`
-- is who the server authenticated, not who the payload claims tapped a screen.
CREATE TABLE IF NOT EXISTS changes (
  seq         BIGSERIAL   PRIMARY KEY,
  entity      TEXT        NOT NULL,
  entity_id   TEXT        NOT NULL,
  op          TEXT        NOT NULL CHECK (op IN ('upsert', 'delete')),
  payload     JSONB,
  hash        TEXT        NOT NULL,
  device_id   TEXT        NOT NULL,
  actor_id    TEXT        NOT NULL DEFAULT 'unknown',
  village_id  TEXT,
  server_ts   TIMESTAMPTZ NOT NULL DEFAULT now(),
  chain       TEXT        NOT NULL
);

CREATE INDEX IF NOT EXISTS changes_seq_idx ON changes (seq);
CREATE INDEX IF NOT EXISTS changes_entity_idx ON changes (entity, entity_id);
CREATE INDEX IF NOT EXISTS changes_village_seq_idx ON changes (village_id, seq);

-- M5: one scheduled roster feed per village. A feed is an addition-only
-- source: clients apply rows they do not already hold and never overwrite an
-- edited local record. Versions are monotonic so a client can trust them.
CREATE TABLE IF NOT EXISTS roster_feeds (
  village_id  TEXT PRIMARY KEY,
  version     INTEGER NOT NULL CHECK (version > 0),
  csv         TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Write contract
-- ---------------------------------------------------------------------------

-- EXACT byte-for-byte match with stableStringify({ seq, entity, id, op, hash,
-- actor }) in server/canonical.mjs: keys alphabetical, no whitespace, seq as a
-- number. server/test-postgres.mjs asserts this equality against Node.
CREATE OR REPLACE FUNCTION umuganda_canonical_change(
  p_seq    BIGINT,
  p_entity TEXT,
  p_id     TEXT,
  p_op     TEXT,
  p_hash   TEXT,
  p_actor  TEXT
) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT '{"actor":'  || to_json(p_actor)::text  ||
         ',"entity":' || to_json(p_entity)::text ||
         ',"hash":'   || to_json(p_hash)::text   ||
         ',"id":'     || to_json(p_id)::text     ||
         ',"op":'     || to_json(p_op)::text     ||
         ',"seq":'    || p_seq::text || '}';
$$;

-- Position in the attestation ladder. A0=1 … A4=5.
CREATE OR REPLACE FUNCTION umuganda_level_rank(p_level TEXT)
RETURNS INTEGER LANGUAGE sql IMMUTABLE AS $$
  SELECT array_position(ARRAY['A0','A1','A2','A3','A4'], p_level);
$$;

-- Annex D rule 1: a record's class is the weakest level among its evidence,
-- never the best one. Records with no evidence return NULL.
CREATE OR REPLACE FUNCTION umuganda_weakest_level(p_payload JSONB)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT s.level
  FROM (
    SELECT CASE
             WHEN jsonb_typeof(p_payload->'evidence') = 'array'
              AND jsonb_array_length(p_payload->'evidence') > 0
             THEN ev->>'level'
             ELSE p_payload->>'level'
           END AS level
    FROM jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(p_payload->'evidence') = 'array'
         AND jsonb_array_length(p_payload->'evidence') > 0
        THEN p_payload->'evidence'
        ELSE jsonb_build_array(jsonb_build_object('level', p_payload->>'level'))
      END
    ) AS ev
  ) s
  WHERE s.level IS NOT NULL
  ORDER BY umuganda_level_rank(s.level) ASC
  LIMIT 1;
$$;

-- Apply one client write, mirroring Store.applyWrite in store.mjs for the
-- storage-level guarantees. Role, evidence-attribution and identity-lock rules
-- stay in the application layer because they need the officer table and the
-- same code path as the reference server.
--
-- p_allowed_villages NULL means national scope; an array fails closed: an
-- unscoped record or a village outside the array is refused.
CREATE OR REPLACE FUNCTION umuganda_apply_write(
  p_entity            TEXT,
  p_entity_id         TEXT,
  p_op                TEXT,
  p_payload           JSONB,
  p_base_hash         TEXT,
  p_hash              TEXT,
  p_device_id         TEXT,
  p_actor_id          TEXT,
  p_village_id        TEXT,
  p_allowed_villages  TEXT[]
) RETURNS TABLE (
  status          TEXT,
  reason          TEXT,
  seq             BIGINT,
  server_payload  JSONB,
  server_hash     TEXT,
  server_deleted  BOOLEAN
) LANGUAGE plpgsql AS $$
DECLARE
  v_current  entities%ROWTYPE;
  v_found    BOOLEAN;
  v_prev     TEXT;
  v_seq      BIGINT;
  v_chain    TEXT;
BEGIN
  IF p_entity NOT IN ('person','household','attendance','audit','auditCheck','resolution','workOutput') THEN
    RETURN QUERY SELECT 'rejected', 'unknown_entity', NULL::BIGINT, NULL::JSONB, NULL::TEXT, NULL::BOOLEAN;
    RETURN;
  END IF;

  IF p_op NOT IN ('upsert','delete') THEN
    RETURN QUERY SELECT 'rejected', 'unknown_op', NULL::BIGINT, NULL::JSONB, NULL::TEXT, NULL::BOOLEAN;
    RETURN;
  END IF;

  IF p_allowed_villages IS NOT NULL THEN
    IF p_village_id IS NULL OR NOT (p_village_id = ANY (p_allowed_villages)) THEN
      RETURN QUERY SELECT 'rejected', 'out_of_scope', NULL::BIGINT, NULL::JSONB, NULL::TEXT, NULL::BOOLEAN;
      RETURN;
    END IF;
  END IF;

  SELECT * INTO v_current
  FROM entities e
  WHERE e.entity = p_entity AND e.entity_id = p_entity_id
  FOR UPDATE;
  v_found := FOUND;

  IF v_found AND v_current.hash = p_hash THEN
    RETURN QUERY SELECT 'duplicate', NULL::TEXT, v_current.seq,
                        NULL::JSONB, v_current.hash, v_current.deleted;
    RETURN;
  END IF;

  IF coalesce(p_base_hash, '') <> coalesce(v_current.hash, '') THEN
    RETURN QUERY SELECT
      'conflict',
      NULL::TEXT,
      (SELECT coalesce(max(c.seq), 0) FROM changes c),
      v_current.payload,
      v_current.hash,
      v_current.deleted;
    RETURN;
  END IF;

  v_seq := nextval(pg_get_serial_sequence('changes', 'seq'));

  SELECT c.chain INTO v_prev FROM changes c ORDER BY c.seq DESC LIMIT 1;

  v_chain := encode(
    digest(
      coalesce(v_prev, '') ||
      umuganda_canonical_change(v_seq, p_entity, p_entity_id, p_op, p_hash, p_actor_id),
      'sha256'
    ),
    'hex'
  );

  INSERT INTO changes (seq, entity, entity_id, op, payload, hash, device_id, actor_id, village_id, chain)
  VALUES (
    v_seq, p_entity, p_entity_id, p_op,
    CASE WHEN p_op = 'delete' THEN NULL ELSE p_payload END,
    p_hash, p_device_id, p_actor_id, p_village_id, v_chain
  );

  INSERT INTO entities (entity, entity_id, payload, hash, deleted, seq, village_id)
  VALUES (
    p_entity, p_entity_id,
    CASE WHEN p_op = 'delete' THEN NULL ELSE p_payload END,
    p_hash, p_op = 'delete', v_seq, p_village_id
  )
  ON CONFLICT (entity, entity_id) DO UPDATE SET
    payload    = excluded.payload,
    hash       = excluded.hash,
    deleted    = excluded.deleted,
    seq        = excluded.seq,
    village_id = coalesce(excluded.village_id, entities.village_id);

  RETURN QUERY SELECT 'accepted', NULL::TEXT, v_seq, NULL::JSONB, p_hash, false;
END;
$$;

-- The change log is append-only at the database boundary, not merely by
-- convention. Even a mistaken migration or a compromised application role
-- cannot rewrite history without raising.
CREATE OR REPLACE FUNCTION umuganda_changes_append_only()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'changes is append-only: % is not permitted', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS changes_append_only ON changes;
CREATE TRIGGER changes_append_only
  BEFORE UPDATE OR DELETE ON changes
  FOR EACH ROW EXECUTE FUNCTION umuganda_changes_append_only();

DROP TRIGGER IF EXISTS changes_no_truncate ON changes;
CREATE TRIGGER changes_no_truncate
  BEFORE TRUNCATE ON changes
  FOR EACH STATEMENT EXECUTE FUNCTION umuganda_changes_append_only();

-- Recompute the whole chain in the database. Returns the first broken seq, or
-- NULL when intact. This is the query an auditor (or a scheduled job) runs.
CREATE OR REPLACE FUNCTION umuganda_verify_chain()
RETURNS BIGINT LANGUAGE plpgsql STABLE AS $$
DECLARE
  r         RECORD;
  v_prev    TEXT := '';
  v_expected TEXT;
BEGIN
  FOR r IN SELECT * FROM changes ORDER BY seq ASC LOOP
    v_expected := encode(
      digest(
        v_prev || umuganda_canonical_change(r.seq, r.entity, r.entity_id, r.op, r.hash, r.actor_id),
        'sha256'
      ),
      'hex'
    );
    IF v_expected <> r.chain THEN
      RETURN r.seq;
    END IF;
    v_prev := r.chain;
  END LOOP;
  RETURN NULL;
END;
$$;

-- Console aggregate. Attendance is reported as a class distribution and a
-- coverage ratio, never as a bare total; the weakest evidence governs.
CREATE OR REPLACE VIEW village_integrity AS
SELECT
  e.village_id,
  count(*) FILTER (WHERE e.entity = 'person'    AND NOT e.deleted) AS persons,
  count(*) FILTER (WHERE e.entity = 'household' AND NOT e.deleted) AS households,
  count(*) FILTER (WHERE e.entity = 'attendance' AND NOT e.deleted) AS attendance,
  count(*) FILTER (
    WHERE e.entity = 'attendance'
      AND NOT e.deleted
      AND umuganda_level_rank(umuganda_weakest_level(e.payload)) >= umuganda_level_rank('A2')
  ) AS attested
FROM entities e
WHERE e.village_id IS NOT NULL
GROUP BY e.village_id;

COMMIT;
