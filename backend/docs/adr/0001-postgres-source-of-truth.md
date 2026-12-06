# ADR 0001: Postgres is the source of truth; Redis is transport

## Status
Accepted.

## Context
BullMQ provides retries, backoff and scheduling, but Redis is volatile: it can be flushed, evicted, restarted or lost during a failover. Treating queue contents as authoritative would lose jobs or leave files permanently "processing".

## Decision
- Persist every task in `processing_jobs` with `PENDING | PROCESSING | DONE | FAILED | CANCELLED`.
- Use the Postgres task id as the BullMQ `jobId`, so re-enqueueing cannot create duplicates.
- Enqueue only **after** the DB transaction commits (avoiding the dual-write problem without an outbox).
- Run a maintenance sweeper that re-enqueues stale `PENDING` tasks, recovers stuck `PROCESSING` tasks, and re-enqueues pending webhook deliveries.

## Consequences
- Redis loss is recoverable; `test/failure/recovery.test.ts` flushes Redis and proves the sweeper heals it.
- An enqueue failure leaves tasks pending for up to the sweep interval; uploads still return `202`.
- Every transition costs a DB write; acceptable at this scale and required for auditability.
