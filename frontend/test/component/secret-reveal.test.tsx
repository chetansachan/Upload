import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SecretReveal } from '../../src/features/shared/SecretReveal';
import { expectNoA11yViolations } from '../axe';

describe('SecretReveal', () => {
  it('masks the secret until revealed and copies it', async () => {
    render(<SecretReveal secret="whsec_test_secret" />);
    expect(screen.getByText(/••/)).toBeInTheDocument();
    expect(screen.queryByText('whsec_test_secret')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Reveal' }));
    expect(screen.getByText('whsec_test_secret')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('whsec_test_secret');
    expect(await screen.findByText('Copied')).toBeInTheDocument();
  });

  it('requires confirmation before closing', async () => {
    const onConfirm = vi.fn();
    render(<SecretReveal secret="whsec_x" onConfirm={onConfirm} />);
    await userEvent.click(screen.getByRole('button', { name: "I've stored it" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Confirmed' })).toBeDisabled();
  });

  it('has no detectable accessibility violations', async () => {
    const { container } = render(<SecretReveal secret="whsec_x" />);
    await expectNoA11yViolations(container);
  });
});
