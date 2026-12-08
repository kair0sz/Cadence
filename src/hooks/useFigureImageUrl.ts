import { useEffect, useState } from 'react';

export function useFigureImageUrl(source: string | Blob | null): string | null {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!(source instanceof Blob)) {
      setBlobUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(source);
    setBlobUrl(objectUrl);

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [source]);

  if (typeof source === 'string') {
    return source;
  }

  return blobUrl;
}
