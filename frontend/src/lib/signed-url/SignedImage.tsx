import { useEffect, useState } from 'react';
import { ImageIcon } from '@primer/octicons-react';
import { invalidateSignedUrl, useSignedUrl } from './useSignedUrl';

export interface SignedImageProps {
  fileId: string;
  variant?: string;
  alt: string;
  className?: string;
  width?: number;
  height?: number;
  initialUrl?: string | null;
  fallback?: React.ReactNode;
}

export function SignedImage({
  fileId,
  variant = 'thumbnail:w320',
  alt,
  className,
  width,
  height,
  initialUrl,
  fallback,
}: SignedImageProps) {
  const [useApi, setUseApi] = useState(!initialUrl);
  const [attempt, setAttempt] = useState(0);
  const [broken, setBroken] = useState(false);
  const query = useSignedUrl(fileId, variant, { enabled: useApi && !broken });

  useEffect(() => {
    if (useApi) void query.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useApi]);

  const url = (useApi ? query.data?.url : initialUrl) ?? initialUrl;
  if (!url || broken) {
    return (
      <>
        {fallback ?? (
          <div className={`${className ?? ''} signed-image-fallback`} role="img" aria-label={`${alt} preview unavailable`}>
            <ImageIcon size={20} />
          </div>
        )}
      </>
    );
  }

  return (
    <img
      src={url}
      alt={alt}
      className={className}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        if (attempt === 0) {
          setAttempt(1);
          invalidateSignedUrl(fileId, variant);
          setUseApi(true);
        } else {
          setBroken(true);
        }
      }}
    />
  );
}
