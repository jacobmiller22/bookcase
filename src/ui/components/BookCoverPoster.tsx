import React from 'react';
import { pickFallbackBookPalette } from './book3dAppearance';
import { useResolvedCoverUrl } from './useResolvedCoverUrl';

interface BookCoverPosterProps {
  readonly coverUrl: string | null;
  readonly title: string;
  readonly authors: readonly string[];
  readonly className?: string;
  readonly tone?: 'dark' | 'light';
}

export const BookCoverPoster: React.FC<BookCoverPosterProps> = ({
  coverUrl,
  title,
  authors,
  className = '',
  tone = 'dark',
}) => {
  const { resolvedUrl, isLoading } = useResolvedCoverUrl(coverUrl);

  if (resolvedUrl) {
    return (
      <img
        src={resolvedUrl}
        alt={title}
        loading="lazy"
        decoding="async"
        draggable={false}
        data-testid="book-cover-img"
        className={`h-full w-full object-cover ${className}`.trim()}
      />
    );
  }

  if (coverUrl && isLoading) {
    const loadingBg = tone === 'dark' ? 'bg-slate-800' : 'bg-slate-200';
    return (
      <div
        aria-hidden="true"
        data-testid="book-cover-loading"
        className={`h-full w-full animate-pulse ${loadingBg} ${className}`.trim()}
      />
    );
  }

  const palette = pickFallbackBookPalette(title).gradientClass;
  const authorLabel = authors.length > 0 ? authors[0] : 'Bookcase';

  return (
    <div
      data-testid="book-cover-fallback"
      className={`relative flex h-full w-full flex-col justify-between overflow-hidden bg-gradient-to-br p-2.5 text-white ${palette} ${className}`.trim()}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-2 bg-gradient-to-r from-black/35 via-white/10 to-transparent"
      />
      <div className="relative pl-1">
        <div className="h-0.5 w-6 rounded-full bg-white/35" />
        <p className="mt-2 line-clamp-4 text-[12px] font-bold leading-snug tracking-tight text-white">
          {title}
        </p>
      </div>
      <p className="relative truncate pl-1 text-[10px] font-medium text-white/75">
        {authorLabel}
      </p>
    </div>
  );
};
