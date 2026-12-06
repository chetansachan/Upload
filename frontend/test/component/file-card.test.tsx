import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FileCard } from '../../src/features/library/FileCard';
import { makeFile } from '../../src/mocks/fixtures';
import { renderWithProviders } from '../render';
import { signInAs } from '../auth';

beforeEach(() => {
  signInAs();
});

describe('FileCard', () => {
  it('links to the file and shows status and size', () => {
    const file = makeFile({ name: 'report.pdf', mime: 'application/pdf', size: 2048, status: 'done' });
    renderWithProviders(<FileCard file={file} />);
    expect(screen.getByRole('link', { name: /report.pdf, done/i })).toHaveAttribute('href', `/files/${file.id}`);
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByText(/2 KB/)).toBeInTheDocument();
  });

  it('supports selection', async () => {
    const onToggleSelect = vi.fn();
    const file = makeFile({ name: 'photo.png', mime: 'image/png', size: 1024, status: 'processing' });
    renderWithProviders(<FileCard file={file} selected={false} onToggleSelect={onToggleSelect} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select photo.png' }));
    expect(onToggleSelect).toHaveBeenCalledWith(file.id);
  });

  it('marks partial failures in the accessible name', () => {
    const file = makeFile({ name: 'broken.png', mime: 'image/png', size: 900, status: 'failed' });
    renderWithProviders(<FileCard file={file} />);
    expect(screen.getByRole('link', { name: /partial results/i })).toBeInTheDocument();
  });
});
