import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LibraryPage } from '../../src/features/library/LibraryPage';
import { getDb } from '../../src/mocks/state';
import { makeFile } from '../../src/mocks/fixtures';
import { renderWithProviders } from '../render';
import { signInAs } from '../auth';

function seedLibrary(): void {
  const db = getDb();
  const files = [
    makeFile({ name: 'alpha.png', mime: 'image/png', size: 1000, status: 'done' }),
    makeFile({ name: 'beta.pdf', mime: 'application/pdf', size: 2000, status: 'done' }),
    makeFile({ name: 'gamma.png', mime: 'image/png', size: 3000, status: 'failed' }),
  ];
  for (const file of files) {
    db.files.set(file.id, file);
    db.owners.set(file.id, 'user-1');
  }
}

beforeEach(() => {
  signInAs();
  seedLibrary();
});

describe('library integration', () => {
  it('filters by type and search', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LibraryPage />, { route: '/files' });

    expect(await screen.findByText('alpha.png')).toBeInTheDocument();
    expect(screen.getByText('beta.pdf')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Type'), 'pdfs');
    await waitFor(() => {
      expect(screen.queryByText('alpha.png')).not.toBeInTheDocument();
      expect(screen.getByText('beta.pdf')).toBeInTheDocument();
    });

    await user.selectOptions(screen.getByLabelText('Type'), 'all');
    await user.type(screen.getByLabelText('Search files'), 'gamma');
    await waitFor(() => {
      expect(screen.getByText('gamma.png')).toBeInTheDocument();
      expect(screen.queryByText('beta.pdf')).not.toBeInTheDocument();
    });
  }, 15_000);

  it('supports selection and bulk delete', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LibraryPage />, { route: '/files' });
    await screen.findByText('gamma.png');

    await user.click(screen.getByRole('checkbox', { name: 'Select all visible files' }));
    expect(await screen.findByText('3 selected')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete files' }));

    expect(await screen.findByText('Deleted 3 files')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('alpha.png')).not.toBeInTheDocument();
      expect(screen.queryByText('beta.pdf')).not.toBeInTheDocument();
    });
  }, 15_000);

  it('filters by server-side status', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LibraryPage />, { route: '/files' });
    await screen.findByText('alpha.png');

    await user.selectOptions(screen.getByLabelText('Status'), 'failed');
    await waitFor(() => {
      expect(screen.getByText('gamma.png')).toBeInTheDocument();
      expect(screen.queryByText('alpha.png')).not.toBeInTheDocument();
    });
  }, 15_000);
});

