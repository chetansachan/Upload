import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProgressBar } from '../../src/design-system/components/ui';

describe('ProgressBar', () => {
  it('exposes progress in 5 percent steps to avoid live-region chatter', () => {
    const { rerender } = render(<ProgressBar value={0.42} label="Upload progress for photo.png" />);
    const bar = screen.getByRole('progressbar', { name: 'Upload progress for photo.png' });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(bar).toHaveAttribute('aria-valuenow', '40');

    rerender(<ProgressBar value={0.97} label="Upload progress for photo.png" />);
    expect(bar).toHaveAttribute('aria-valuenow', '95');
  });

  it('clamps out-of-range values', () => {
    render(<ProgressBar value={1.8} label="Clamped" />);
    expect(screen.getByRole('progressbar', { name: 'Clamped' })).toHaveAttribute('aria-valuenow', '100');
  });
});
