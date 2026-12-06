# State machine

## Task states

| From | Allowed to | Notes |
|---|---|---|
| `pending` | `processing`, `cancelled` | initial state; retries return here |
| `processing` | `done`, `failed`, `pending`, `cancelled` | `pending` = retry scheduled with backoff |
| `done` | — | terminal |
| `failed` | `pending` | terminal for aggregation, but reprocess/admin retry may reset it |
| `cancelled` | — | terminal; e.g. infected file cancels siblings |

Every transition is a compare-and-set:

```sql
UPDATE processing_jobs
   SET status = 'processing', attempts = attempts + 1, started_at = now()
 WHERE id = $1 AND status = 'pending'
RETURNING *;
```

Zero rows means someone else owns the job (duplicate delivery, stalled retry, reprocess race). The worker acknowledges the BullMQ job and exits without side effects.

## File states exposed by the API

| Status | Meaning |
|---|---|
| `pending` | stored; no task started |
| `processing` | at least one task started or queued |
| `done` | every task succeeded |
| `failed` | every task terminal and at least one failed/cancelled; `partial: true`, existing artifacts are still served |
| `rejected` | scan found malware; the original object is deleted and downloads are blocked |
| `deleted` | soft-deleted; quota already released; purged after retention |

Aggregation is pure (`src/modules/jobs/state-machine.ts`):

1. If every task is terminal:
   - infected scan → `rejected`
   - any `failed` or `cancelled` → `failed`, `partial: true`
   - otherwise → `done`
2. Otherwise:
   - any `processing`/`done`/`failed` → `processing`
   - else → `pending`

The database sweep runs inside a transaction holding `SELECT … FOR UPDATE` on the file row, so concurrent finishing tasks serialize and exactly one outbox event is written.

## File-level transitions

```
pending     → processing | done | failed | rejected | deleted
processing  → done | failed | rejected | deleted
done        → deleted
failed      → processing (reprocess) | deleted
rejected    → deleted
deleted     → —
```

`ALLOWED_FILE_TRANSITIONS` is defined in code and covered by unit tests.

## Scan gating

- `scan_status=pending` → non-scan tasks throw `SCAN_PENDING` (transient) and retry.
- `clean` or `skipped` → processing allowed.
- `infected` → non-scan tasks fail permanently; the file becomes `rejected`.
- `error` → non-scan tasks fail permanently (policy choice; configurable by changing the scanner).
