import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PipelineNode } from '../../src/features/file-detail/PipelineNode';
import type { PipelineNode as PipelineNodeData } from '../../src/lib/pipeline/buildPipelineGraph';

function node(overrides: Partial<PipelineNodeData> = {}): PipelineNodeData {
  return {
    id: 'thumbnail',
    label: 'Thumbnails',
    task: 'thumbnail',
    status: 'processing',
    attempts: 1,
    maxAttempts: 4,
    errorCode: null,
    errorMessage: null,
    nextRetryAt: null,
    description: 'Creates WebP thumbnails.',
    retryable: true,
    ...overrides,
  };
}

describe('PipelineNode', () => {
  it('shows text status, attempts and a retry countdown', () => {
    render(
      <PipelineNode
        node={node({
          status: 'retrying',
          attempts: 2,
          errorCode: 'PDF_TIMEOUT',
          errorMessage: 'Timed out.',
          nextRetryAt: new Date(Date.now() + 5000).toISOString(),
        })}
      />,
    );
    expect(screen.getByText('Thumbnails')).toBeInTheDocument();
    expect(screen.getByText('Retrying')).toBeInTheDocument();
    expect(screen.getByText('Attempt 2 of 4')).toBeInTheDocument();
    expect(screen.getByText(/Retrying in \d+/)).toBeInTheDocument();
    expect(screen.getByText('PDF_TIMEOUT')).toBeInTheDocument();
  });

  it('offers retry for a retryable failure', async () => {
    const onRetry = vi.fn();
    render(<PipelineNode node={node({ status: 'failed', errorCode: 'PROCESSING_ABORTED' })} onRetry={onRetry} />);
    await userEvent.click(screen.getByRole('button', { name: 'Retry processing' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('does not offer retry for a permanent failure', () => {
    render(
      <PipelineNode
        node={node({ status: 'failed', errorCode: 'IMAGE_DECODE_FAILED', retryable: false })}
        onRetry={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Retry processing' })).not.toBeInTheDocument();
  });

  it('renders skipped nodes with a text explanation', () => {
    render(<PipelineNode node={node({ status: 'skipped', attempts: 0 })} />);
    expect(screen.getByText('Skipped')).toBeInTheDocument();
  });
});
