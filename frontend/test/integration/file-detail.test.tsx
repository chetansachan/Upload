import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FileDetailPage } from '../../src/features/file-detail/FileDetailPage';
import { api } from '../../src/lib/api/client';
import { setSimulatorConfig } from '../../src/mocks/state';
import { renderWithProviders } from '../render';
import { pngFile, signInAs } from '../auth';

beforeEach(() => {
  signInAs();
  setSimulatorConfig({ stepMs: 120 });
});

describe('file detail integration', () => {
  it('tracks the two-phase upload → processing → done lifecycle and lists artifacts', async () => {
    const upload = await api.uploadFile(pngFile('hero.png'), { tasks: 'inspect,thumbnail,compress' });
    renderWithProviders(<FileDetailPage />, { route: `/files/${upload.id}`, path: '/files/:id' });

    expect(await screen.findByText('hero.png')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('file-status')).toHaveTextContent(/Queued|Processing/);
    });

    await waitFor(
      () => {
        expect(screen.getByTestId('file-status')).toHaveTextContent('Ready');
      },
      { timeout: 8_000 },
    );

    expect(screen.getByText(/100% complete/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Artifacts' }));
    expect(await screen.findByText('compressed')).toBeInTheDocument();
    expect(screen.getAllByText('thumbnail').length).toBeGreaterThan(0);
  }, 20_000);

  it('creates a share link with an explicit expiry', async () => {
    const upload = await api.uploadFile(pngFile('share.png'));
    renderWithProviders(<FileDetailPage />, { route: `/files/${upload.id}`, path: '/files/:id' });
    await screen.findByText('share.png');

    await userEvent.click(screen.getByRole('button', { name: 'Share link' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Create link' }));

    const link = await screen.findByLabelText('Share link');
    expect(link).toHaveValue();
    expect((link as HTMLInputElement).value).toContain('/mock/assets/');
    expect(screen.getByText(/Expires/)).toBeInTheDocument();
    expect(screen.getByText(/Anyone with this link/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(navigator.clipboard.writeText).toHaveBeenCalled();
  }, 20_000);

  it('shows a partial-failure banner with retry when processing fails', async () => {
    setSimulatorConfig({ failTask: 'compress', failCode: 'PROCESSING_ABORTED' });
    const upload = await api.uploadFile(pngFile('broken.png'));
    renderWithProviders(<FileDetailPage />, { route: `/files/${upload.id}`, path: '/files/:id' });
    await screen.findByText('broken.png');

    await waitFor(
      () => {
        expect(screen.getByTestId('file-status')).toHaveTextContent('Needs attention');
      },
      { timeout: 8_000 },
    );
    expect(screen.getByText('Processing failed.')).toBeInTheDocument();
    expect(screen.getByText('PROCESSING_ABORTED')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Retry processing' }).length).toBeGreaterThan(0);
  }, 20_000);
});
