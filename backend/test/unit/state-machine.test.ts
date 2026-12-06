import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ALLOWED_JOB_TRANSITIONS,
  aggregateJobStatuses,
  canTransitionFile,
  canTransitionJob,
  isTerminalJobStatus,
  type FileStatus,
  type JobStatus,
} from '../../src/modules/jobs/state-machine';

const JOB_STATUSES: JobStatus[] = ['pending', 'processing', 'done', 'failed', 'cancelled'];

describe('job state machine', () => {
  it('allows exactly the documented transitions', () => {
    const allowed: Array<[JobStatus, JobStatus]> = [
      ['pending', 'processing'],
      ['pending', 'cancelled'],
      ['processing', 'done'],
      ['processing', 'failed'],
      ['processing', 'pending'],
      ['processing', 'cancelled'],
      ['failed', 'pending'],
    ];
    for (const from of JOB_STATUSES) {
      for (const to of JOB_STATUSES) {
        const expected = allowed.some(([a, b]) => a === from && b === to);
        expect(canTransitionJob(from, to)).toBe(expected);
      }
    }
  });

  it('never leaves a completed state', () => {
    for (const terminal of ['done', 'cancelled'] as JobStatus[]) {
      expect(isTerminalJobStatus(terminal)).toBe(true);
      expect(ALLOWED_JOB_TRANSITIONS[terminal]).toHaveLength(0);
    }
    // `failed` is terminal for aggregation but may be retried by reprocess.
    expect(isTerminalJobStatus('failed')).toBe(true);
    expect(ALLOWED_JOB_TRANSITIONS.failed).toEqual(['pending']);
    for (const active of ['pending', 'processing'] as JobStatus[]) {
      expect(isTerminalJobStatus(active)).toBe(false);
    }
  });

  it('enforces file-level transitions', () => {
    expect(canTransitionFile('pending', 'processing')).toBe(true);
    expect(canTransitionFile('processing', 'done')).toBe(true);
    expect(canTransitionFile('failed', 'processing')).toBe(true);
    expect(canTransitionFile('deleted', 'pending')).toBe(false);
    expect(canTransitionFile('done', 'pending')).toBe(false);
  });
});

describe('file aggregation', () => {
  it('reports pending before any task starts', () => {
    expect(aggregateJobStatuses(['pending', 'pending'], 'pending').status).toBe('pending');
  });

  it('reports processing once one task starts', () => {
    const result = aggregateJobStatuses(['done', 'pending', 'pending'], 'pending');
    expect(result.status).toBe('processing');
    expect(result.allTerminal).toBe(false);
  });

  it('reports done when every task succeeded', () => {
    const result = aggregateJobStatuses(['done', 'done', 'done'], 'processing');
    expect(result).toMatchObject({ status: 'done', partial: false, allTerminal: true, changed: true });
  });

  it('reports failed with partial results when any task failed', () => {
    const result = aggregateJobStatuses(['done', 'failed', 'cancelled'], 'processing');
    expect(result).toMatchObject({ status: 'failed', partial: true, allTerminal: true });
  });

  it('reports rejected for infected files', () => {
    const result = aggregateJobStatuses(['failed', 'cancelled'], 'processing', 'infected');
    expect(result.status).toBe('rejected');
  });

  it('does not regress terminal files', () => {
    expect(aggregateJobStatuses(['done'], 'done').changed).toBe(false);
    expect(aggregateJobStatuses(['failed'], 'failed').changed).toBe(false);
  });

  it('treats a deleted file as terminal', () => {
    expect(aggregateJobStatuses(['pending'], 'deleted').status).toBe('deleted');
  });
});

describe('aggregation invariants (property-based)', () => {
  it('a terminal aggregate is always a terminal file status', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom<JobStatus>(...JOB_STATUSES), { maxLength: 12 }),
        fc.constantFrom<FileStatus>('pending', 'processing', 'done', 'failed'),
        fc.constantFrom<'skipped' | 'infected' | 'clean'>('skipped', 'infected', 'clean'),
        (statuses, current, scanStatus) => {
          const result = aggregateJobStatuses(statuses, current, scanStatus);
          if (result.allTerminal) {
            expect(['done', 'failed', 'rejected']).toContain(result.status);
            expect(result.partial).toBe(
              statuses.some((status) => status === 'failed') || statuses.some((status) => status === 'cancelled'),
            );
          }
          return true;
        },
      ),
      { numRuns: 200 },
    );
  });

  it('never reports done when a task was cancelled', () => {
    expect(aggregateJobStatuses(['cancelled'], 'processing').status).toBe('failed');
    expect(aggregateJobStatuses(['done', 'cancelled'], 'processing').status).toBe('failed');
  });

  it('only reports done when every task succeeded', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom<JobStatus>(...JOB_STATUSES), { maxLength: 10 }), (statuses) => {
        const result = aggregateJobStatuses(statuses, 'processing', 'clean');
        if (result.status === 'done') expect(statuses.every((status) => status === 'done')).toBe(true);
        return true;
      }),
      { numRuns: 200 },
    );
  });
});
