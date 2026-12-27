import { useEffect, useState } from 'react';
import { useCoverCache } from '../../composition/AppContext';

export interface ResolvedCoverState {
  readonly resolvedUrl: string | null;
  readonly isLoading: boolean;
}

interface AsyncResolveState {
  readonly sourceUrl: string;
  readonly resolvedUrl: string | null;
}

export function useResolvedCoverUrl(coverUrl: string | null): ResolvedCoverState {
  const coverCache = useCoverCache();
  const cachedUrl = coverUrl ? coverCache.getCachedUrl(coverUrl) : null;

  const [asyncState, setAsyncState] = useState<AsyncResolveState | null>(null);

  useEffect(() => {
    if (!coverUrl || cachedUrl) {
      return;
    }

    let cancelled = false;
    void coverCache.resolveCoverUrl(coverUrl).then((url) => {
      if (!cancelled) {
        setAsyncState({ sourceUrl: coverUrl, resolvedUrl: url });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [coverUrl, cachedUrl, coverCache]);

  if (!coverUrl) {
    return { resolvedUrl: null, isLoading: false };
  }

  if (cachedUrl) {
    return { resolvedUrl: cachedUrl, isLoading: false };
  }

  if (asyncState && asyncState.sourceUrl === coverUrl) {
    return { resolvedUrl: asyncState.resolvedUrl, isLoading: false };
  }

  return { resolvedUrl: null, isLoading: true };
}
