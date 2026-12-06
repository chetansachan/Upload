import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UploadItem } from '../../src/features/uploads/UploadItem';
import type { UploadRecord } from '../../src/lib/uploads/store';
import { renderWithProviders } from '../render';
import { signInAs } from '../auth';

function record(overrides: Partial<UploadRecord> = {}): UploadRecord {
  return {
    id: 'upload-1',
    name: 'photo.png',
    size: 4_000_000,
    type: 'image/png',
    lastModified: 1,
    status: 'uploading',
    loaded: 1_000_000,
    total: 4_000_000,
    progress: 0.25,
    speedBps: 1_500_000,
    etaSeconds: 2,
    attempts: 1,
    maxAttempts: 4,
    idempotencyKey: 'key',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

beforeEach(() => {
  signInAs();
});

describe('UploadItem', () => {
  it('shows progress, speed, ETA and a cancel action while uploading', () => {
    const onCancel = vi.fn();
    renderWithProviders(
      <UploadItem record={record()} onCancel={onCancel} onRetry={vi.fn()} />,
    );
    expect(screen.getByRole('progressbar', { name: 'Upload progress for photo.png' })).toHaveAttribute(
      'aria-valuenow',
      '25',
    );
    expect(screen.getByText('1.4 MB/s')).toBeInTheDocument();
    expect(screen.getByText('about 2 s left')).toBeInTheDocument();
    return userEvent.click(screen.getByRole('button', { name: 'Cancel' })).then(() => {
      expect(onCancel).toHaveBeenCalledWith('upload-1');
    });
  });

  it('shows the retry attempt count', () => {
    renderWithProviders(
      <UploadItem
        record={record({ status: 'retrying', attempts: 2, errorCode: 'RATE_LIMITED', errorMessage: 'Too many uploads.' })}
        onCancel={vi.fn()}
        onRetry={vi.fn()}
      />,
    );
    expect(screen.getByText('Retrying (2 of 4)')).toBeInTheDocument();
    expect(screen.getByText('Too many uploads.')).toBeInTheDocument();
  });

  it('offers retry after a failure', async () => {
    const onRetry = vi.fn();
    renderWithProviders(
      <UploadItem
        record={record({ status: 'failed', errorCode: 'NETWORK_ERROR', errorMessage: 'Connection lost.' })}
        onCancel={vi.fn()}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText('NETWORK_ERROR')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry upload' }));
    expect(onRetry).toHaveBeenCalledWith('upload-1');
  });
});
