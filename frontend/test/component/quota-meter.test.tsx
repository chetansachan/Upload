import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QuotaMeter } from '../../src/features/shared/QuotaMeter';
import { expectNoA11yViolations } from '../axe';
import type { Usage } from '../../src/lib/api/types';

function usage(usedPercent: number): Usage {
  const quotaBytes = 1000;
  const usedBytes = Math.round((usedPercent / 100) * quotaBytes);
  return {
    quotaBytes,
    usedBytes,
    reservedBytes: 0,
    remainingBytes: quotaBytes - usedBytes,
    actualBytes: usedBytes,
  };
}

describe('QuotaMeter', () => {
  it('exposes usage and remaining storage', () => {
    render(<QuotaMeter usage={usage(72)} />);
    const meter = screen.getByRole('progressbar', { name: 'Storage quota' });
    expect(meter).toHaveAttribute('aria-valuenow', '72');
    expect(meter).toHaveAttribute('aria-valuetext', '72% used, 280 B left');
    expect(screen.getByText(/72% used/)).toBeInTheDocument();
  });

  it('announces only threshold crossings', () => {
    const { rerender, container } = render(<QuotaMeter usage={usage(70)} />);
    const status = container.querySelector('[role="status"]');
    expect(status?.textContent).toBe('');

    rerender(<QuotaMeter usage={usage(85)} />);
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Storage is over 80 percent used.');

    rerender(<QuotaMeter usage={usage(96)} />);
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Storage is almost full.');
  });

  it('has no detectable accessibility violations', async () => {
    const { container } = render(<QuotaMeter usage={usage(40)} />);
    await expectNoA11yViolations(container);
  });
});
