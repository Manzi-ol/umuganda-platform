import type { SyncEntity } from '../../db/types';

/** Wire types. The server validates these and never trusts them. */

export interface WireRecord {
  entity: SyncEntity;
  id: string;
  op: 'upsert' | 'delete';
  payload: unknown;
  baseHash: string | null;
  hash: string;
}

export type PushResult =
  | { key: string; status: 'accepted'; seq: number; hash: string }
  | { key: string; status: 'duplicate'; seq: number; hash: string }
  | {
      key: string;
      status: 'conflict';
      seq: number;
      hash: string;
      server: { payload: unknown; hash: string; deleted: boolean } | null;
    }
  | { key: string; status: 'rejected'; reason: string; expectedHash?: string };

export interface PushResponse {
  ok: boolean;
  results: PushResult[];
  cursor: number;
}

export interface PullChange {
  seq: number;
  entity: SyncEntity;
  id: string;
  op: 'upsert' | 'delete';
  payload: unknown;
  hash: string;
}

export interface PullResponse {
  ok: boolean;
  changes: PullChange[];
  cursor: number;
  hasMore: boolean;
}

export interface HealthResponse {
  ok: boolean;
  service?: string;
  version?: string;
  serverTime?: string;
  changes?: number;
  entities?: number;
  devices?: number;
}

export interface VerifyResponse {
  ok: boolean;
  changes?: number;
  brokenAt?: number | null;
  reason?: string | null;
  error?: string;
}
