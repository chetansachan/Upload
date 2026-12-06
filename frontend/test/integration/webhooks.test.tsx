import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { WebhooksPage } from '../../src/features/webhooks/WebhooksPage';
import { renderWithProviders } from '../render';
import { signInAs } from '../auth';

beforeEach(() => {
  signInAs();
});

describe('webhooks integration', () => {
  it('creates an endpoint, reveals the secret once, and records a test delivery', async () => {
    const user = userEvent.setup();
    renderWithProviders(<WebhooksPage />, { route: '/webhooks' });

    await user.click(screen.getByRole('button', { name: 'Add endpoint' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Endpoint URL'), 'https://example.com/hook');
    await user.click(within(dialog).getByRole('button', { name: 'Add endpoint' }));

    expect(await screen.findByText('Webhook signing secret')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reveal' }));
    expect(screen.getByText(/whsec_mock_/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "I've stored it" }));

    expect(await screen.findByText('https://example.com/hook')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Send test event' }));
    expect(await screen.findByText('Test event queued')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Deliveries' })).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Deliveries' }));
    expect(await screen.findByText('success')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Redeliver' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Redeliver' }));
    expect(await screen.findByText('Redelivery queued')).toBeInTheDocument();
  }, 20_000);

  it('rejects an insecure webhook URL with a server error message', async () => {
    const user = userEvent.setup();
    renderWithProviders(<WebhooksPage />, { route: '/webhooks' });
    await user.click(screen.getByRole('button', { name: 'Add endpoint' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Endpoint URL'), 'http://example.com/hook');
    await user.click(within(dialog).getByRole('button', { name: 'Add endpoint' }));

    expect(await screen.findByText('Webhook URLs must use https.')).toBeInTheDocument();
  }, 10_000);
});
