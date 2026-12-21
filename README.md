# Umuganda Digital Platform — Investment Proposal

A donor-facing investment proposal for a national design and three-district pilot of a digital attendance and work-output system for Rwanda's Umuganda community work programme.

**Owner:** MINALOC (proposed)
**Status:** Draft v0.1 — not for circulation until MINALOC Legal Affairs clears the placeholders

## Files

| File | What it is |
|---|---|
| `REVIEW.md` | MINALOC technical-review quick start, local sample fixture, verification results |
| `proposal.md` | The full proposal: 15 sections plus 7 annexes |
| `logframe.csv` | Machine-readable results framework — import into Excel/Sheets |
| `app/` | The offline-first PWA and bundled NISR geography |
| `server/` | Local reference server, governance rules, Postgres contract |

## What changed from the earlier draft

The earlier draft was a literature synthesis shaped like a proposal. This version is a proposal that cites literature. The substantive differences:

1. **Evidence grading.** Every claim is graded E1 (Rwanda, comparable problem) through E4 (assumption). E2 and E3 findings no longer masquerade as validated impact.
2. **Identity model corrected.** The binding key is village/household residency, not national ID. National ID is an attribute.
3. **Attestation added.** The prior draft had no answer to "who verifies that someone was actually present?" — the single hard problem in any attendance system. Section 6.4 and Annex D address it.
4. **Auth model corrected.** JWT is a session token, not an authentication factor. USSD is explicitly capped at low assurance.
5. **Offline mode reassigned.** Now correctly scoped to Android and agent-assisted capture; USSD is network-dependent by construction.
6. **Legal basis named.** Law No. 058/2021, NCSA, DPIA, retention, and data-sharing instruments are now requirements, with a gate.
7. **Costs modelled.** USSD per-session fees at national scale are quantified as a formula and flagged as the recurrent item most likely to kill the service after the grant.
8. **Phase gates with stop conditions.** Including explicit "do not proceed" criteria at Gates 0 and 2.
9. **Evaluation designed.** Stepped-wedge across district waves, so the rollout produces a comparison group for free.
10. **Citation errors logged.** Annex G records the arithmetic and attribution problems found in the source set (e.g. $125 × 19 ≠ $2,580; "45% faster" vs 8/12–15s; d-IDS attributed to an enterprise-directory study).

## How to use the placeholders

Unverified figures appear as `[TBC: description — owner]`. Annex A lists all twelve, with an owner and a due date. Two of them are hard blockers before Gate 0:

- **P1** — the governing legal instrument for Umuganda
- **P9** — the recurrent budget commitment

## Next steps

1. Legal Affairs to close P1 and P7; this may change the scope of Section 7.
2. MINALOC Planning to close P2 and P3 so the budget can move from percentages to figures.
3. Commission the Phase 0 baseline; it closes P4, P5 and P11 and is the largest single derisking step.
4. Decide whether RISA is delivery partner or whether the build is contracted (Section 8.1).
