import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CompareSlider } from '../../src/features/file-detail/CompareSlider';

describe('CompareSlider', () => {
  it('is operable by keyboard with a text alternative', () => {
    render(
      <CompareSlider
        originalUrl="https://example.test/original.png"
        compressedUrl="https://example.test/compressed.webp"
        alt="product.png"
        savingsPercent={45}
        originalSize="1 MB"
        compressedSize="550 KB"
      />,
    );
    const slider = screen.getByRole('slider', { name: 'Compare original and compressed image' });
    expect(slider).toHaveAttribute('aria-valuenow', '50');

    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(slider).toHaveAttribute('aria-valuenow', '55');
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(slider).toHaveAttribute('aria-valuenow', '0');
    fireEvent.keyDown(slider, { key: 'End' });
    expect(slider).toHaveAttribute('aria-valuenow', '100');

    expect(screen.getByText(/45% smaller/)).toBeInTheDocument();
    expect(screen.getByAltText('Compressed version of product.png')).toBeInTheDocument();
  });
});
