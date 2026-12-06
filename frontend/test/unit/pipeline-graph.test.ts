import { describe, expect, it } from 'vitest';
import { buildPipelineGraph } from '../../src/lib/pipeline/buildPipelineGraph';
import { makeFile } from '../../src/mocks/fixtures';
import type { FileDetail } from '../../src/lib/api/types';

function withJobs(file: FileDetail, tasks: string[]): FileDetail {
  return { ...file, jobs: file.jobs.filter((job) => tasks.includes(job.task)) };
}

describe('buildPipelineGraph', () => {
  it('builds the image pipeline with a complete summary', () => {
    const file = makeFile({ name: 'photo.png', mime: 'image/png', size: 1000, status: 'done' });
    const graph = buildPipelineGraph(file);
    expect(graph.nodes.map((node) => node.id)).toEqual(['upload', 'scan', 'inspect', 'thumbnail', 'compress', 'done']);
    expect(graph.edges).toHaveLength(6);
    expect(graph.summary).toMatchObject({ total: 5, done: 5, failed: 0, percent: 100, hasFailure: false });
    expect(graph.nodes.every((node) => node.status === 'done')).toBe(true);
  });

  it('builds the PDF pipeline', () => {
    const file = makeFile({ name: 'report.pdf', mime: 'application/pdf', size: 2000, status: 'done' });
    const graph = buildPipelineGraph(file);
    expect(graph.nodes.map((node) => node.id)).toEqual([
      'upload',
      'scan',
      'pdf_info',
      'pdf_text',
      'pdf_preview',
      'done',
    ]);
    expect(graph.summary.percent).toBe(100);
  });

  it('marks a failed permanent task as not retryable', () => {
    const file = makeFile({ name: 'broken.png', mime: 'image/png', size: 900, status: 'failed' });
    const graph = buildPipelineGraph(file);
    const failed = graph.nodes.find((node) => node.id === 'thumbnail');
    expect(failed?.status).toBe('failed');
    expect(failed?.errorCode).toBe('IMAGE_DECODE_FAILED');
    expect(failed?.retryable).toBe(false);
    expect(graph.summary.hasFailure).toBe(true);
    expect(graph.summary.retryable).toBe(false);
    expect(graph.nodes.find((node) => node.id === 'done')?.status).toBe('failed');
  });

  it('maps a pending retry to the retrying state', () => {
    const file = makeFile({ name: 'retry.png', mime: 'image/png', size: 900, status: 'pending' });
    const job = file.jobs.find((candidate) => candidate.task === 'thumbnail');
    if (job) {
      job.status = 'pending';
      job.attempts = 2;
      job.nextRetryAt = new Date(Date.now() + 5000).toISOString();
    }
    const graph = buildPipelineGraph(file);
    const thumbnail = graph.nodes.find((node) => node.id === 'thumbnail');
    expect(thumbnail?.status).toBe('retrying');
    expect(thumbnail?.attempts).toBe(2);
  });

  it('shows tasks that were not requested as skipped', () => {
    const file = withJobs(makeFile({ name: 'partial.png', mime: 'image/png', size: 900, status: 'done' }), [
      'scan',
      'inspect',
      'thumbnail',
    ]);
    const graph = buildPipelineGraph(file);
    expect(graph.nodes.find((node) => node.id === 'compress')?.status).toBe('skipped');
    expect(graph.summary.done).toBe(5);
  });

  it('shows the scan as skipped when scanning is disabled', () => {
    const file = withJobs(
      { ...makeFile({ name: 'noscan.png', mime: 'image/png', size: 900, status: 'done' }), scanStatus: 'skipped' },
      ['inspect', 'thumbnail', 'compress'],
    );
    const graph = buildPipelineGraph(file);
    expect(graph.nodes.find((node) => node.id === 'scan')?.status).toBe('skipped');
  });

  it('treats a retryable transient error as retryable', () => {
    const file = makeFile({ name: 'transient.png', mime: 'image/png', size: 900, status: 'failed' });
    const job = file.jobs.find((candidate) => candidate.task === 'thumbnail');
    if (job) {
      job.errorCode = 'PROCESSING_ABORTED';
      job.errorMessage = 'Processing aborted';
    }
    const graph = buildPipelineGraph(file);
    expect(graph.nodes.find((node) => node.id === 'thumbnail')?.retryable).toBe(true);
    expect(graph.summary.retryable).toBe(true);
  });
});
