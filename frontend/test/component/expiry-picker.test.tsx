import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExpiryPicker } from '../../src/features/shared/ExpiryPicker';

describe('ExpiryPicker', () => {
  it('disables options above the server cap with a reason', () => {
    render(<ExpiryPicker value="300" onChange={vi.fn()} maxSeconds={3600} />);
    const day = screen.getByRole('radio', { name: '24 hours' });
    expect(day).toBeDisabled();
    expect(day).toHaveAttribute('title', expect.stringContaining('server caps'));
    expect(screen.getByRole('radio', { name: '1 hour' })).toBeEnabled();
  });

  it('reports the selected expiry', async () => {
    const onChange = vi.fn();
    render(<ExpiryPicker value="300" onChange={onChange} maxSeconds={86400} />);
    await userEvent.click(screen.getByRole('radio', { name: '1 hour' }));
    expect(onChange).toHaveBeenCalledWith('3600');
  });
});
