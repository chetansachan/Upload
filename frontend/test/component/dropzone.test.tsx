import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Dropzone } from '../../src/features/shared/Dropzone';
import { pngFile } from '../auth';
import { expectNoA11yViolations } from '../axe';

function zoneFor(input: HTMLElement): HTMLElement {
  return input.closest('div') as HTMLElement;
}

describe('Dropzone', () => {
  it('offers a keyboard-operable file picker', async () => {
    const { container } = render(<Dropzone onFiles={vi.fn()} />);
    const input = screen.getByLabelText('Choose files to upload');
    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('multiple');
    expect(input).not.toHaveAttribute('disabled');
    await expectNoA11yViolations(container);
  });

  it('accepts a dropped file', () => {
    const onFiles = vi.fn();
    render(<Dropzone onFiles={onFiles} />);
    const input = screen.getByLabelText('Choose files to upload');
    const file = pngFile('drop.png');
    fireEvent.drop(zoneFor(input), {
      dataTransfer: { types: ['Files'], files: [file] },
    });
    expect(onFiles).toHaveBeenCalledWith([file]);
  });

  it('reports an invalid drop with an alert', () => {
    const onFiles = vi.fn();
    render(<Dropzone onFiles={onFiles} />);
    const input = screen.getByLabelText('Choose files to upload');
    fireEvent.drop(zoneFor(input), { dataTransfer: { types: [], files: [] } });
    expect(onFiles).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/does not look like a file/i);
  });

  it('disables the picker with a visible reason', () => {
    render(<Dropzone onFiles={vi.fn()} disabled disabledReason="Storage is full." />);
    expect(screen.getByLabelText('Choose files to upload')).toBeDisabled();
    expect(screen.getByText('Storage is full.')).toBeInTheDocument();
  });
});
