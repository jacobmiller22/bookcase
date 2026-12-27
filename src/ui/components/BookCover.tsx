import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { useCoverCache } from '../../composition/AppContext';

export type BookCoverSize = 'sm' | 'md' | 'lg';

interface BookCoverProps {
  readonly coverUrl: string | null;
  readonly title: string;
  readonly size?: BookCoverSize;
  readonly className?: string;
}

const SIZE_CLASSES: Record<
  BookCoverSize,
  { readonly box: string; readonly icon: string }
> = {
  sm: { box: 'h-12 w-9 rounded-md', icon: 'h-4 w-4' },
  md: { box: 'h-20 w-14 rounded-lg', icon: 'h-6 w-6' },
  lg: { box: 'h-28 w-20 rounded-lg', icon: 'h-7 w-7' },
};

export const BookCover: React.FC<BookCoverProps> = ({
  coverUrl,
  title,
  size = 'sm',
  className = '',
}) => {
  const coverCache = useCoverCache();
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() =>
    coverUrl ? coverCache.getCachedUrl(coverUrl) : null,
  );

  useEffect(() => {
    if (!coverUrl) {
      setResolvedUrl(null);
      return;
    }

    const cached = coverCache.getCachedUrl(coverUrl);
    if (cached) {
      setResolvedUrl(cached);
      return;
    }

    let cancelled = false;
    setResolvedUrl(null);

    void coverCache.resolveCoverUrl(coverUrl).then((url) => {
      if (!cancelled) {
        setResolvedUrl(url);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [coverUrl, coverCache]);

  const { box, icon } = SIZE_CLASSES[size];
  const baseClass = `shrink-0 border border-slate-200 bg-slate-100 ${box} ${className}`.trim();

  if (!coverUrl) {
    return (
      <div
        className={`flex items-center justify-center text-slate-400 ${baseClass}`}
        data-testid="book-cover-empty"
      >
        <BookOpen className={icon} />
      </div>
    );
  }

  if (!resolvedUrl) {
    return (
      <div
        aria-hidden="true"
        className={baseClass}
        data-testid="book-cover-loading"
      />
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={title}
      loading="lazy"
      decoding="async"
      data-testid="book-cover-img"
      className={`object-cover ${baseClass}`}
    />
  );
};
