import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusBadge } from '../../src/features/shared/StatusBadge';
import { expectNoA11yViolations } from '../axe';

describe('StatusBadge', () => {
  it('renders an icon and label for every status (never color alone)', () => {
    const { container, rerender } = render(<StatusBadge status="pending" />);
    expect(screen.getByText('Queued')).toBeInTheDocument();

    for (const [status, label] of [
      ['processing', 'Processing'],
      ['done', 'Ready'],
      ['failed', 'Needs attention'],
      ['canceled', 'Canceled'],
      ['skipped', 'Skipped'],
      ['rejected', 'Rejected'],
    ] as const) {
      rerender(<StatusBadge status={status} />);
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(container.querySelector('span[aria-hidden="true"] svg')).toBeTruthy();
    }
  });

  it('shows retry attempts in the label', () => {
    render(<StatusBadge status="retrying" attempts={2} maxAttempts={5} />);
    expect(screen.getByText('Retrying (2 of 5)')).toBeInTheDocument();
  });

  it('has no detectable accessibility violations', async () => {
    const { container } = render(
      <div>
        <StatusBadge status="done" />
        <StatusBadge status="failed" />
        <StatusBadge status="retrying" attempts={1} maxAttempts={4} />
      </div>,
    );
    await expectNoA11yViolations(container);
  });
});
