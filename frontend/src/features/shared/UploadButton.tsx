import { createContext, useContext, type ButtonHTMLAttributes } from 'react';
import clsx from 'clsx';
import { UploadIcon } from '@primer/octicons-react';
import { Button } from '../../design-system/components/ui';

/**
 * The console keeps exactly one file input, in the sidebar header. Pages open it
 * through this context so the picker, the drag-and-drop zone and the tray all
 * feed the same upload manager.
 */
const UploadPickerContext = createContext<(() => void) | null>(null);

export const UploadPickerProvider = UploadPickerContext.Provider;

export function UploadButton({
  children = 'Upload files',
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  const openPicker = useContext(UploadPickerContext);
  return (
    <Button
      {...rest}
      data-testid="upload-button"
      variant="primary"
      icon={<UploadIcon size={16} />}
      className={clsx(className)}
      disabled={rest.disabled || !openPicker}
      onClick={(event) => {
        rest.onClick?.(event);
        openPicker?.();
      }}
    >
      {children}
    </Button>
  );
}
