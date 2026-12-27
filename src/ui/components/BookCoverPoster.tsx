import React from 'react';
import { useResolvedCoverUrl } from './useResolvedCoverUrl';

interface BookCoverPosterProps {
  readonly coverUrl: string | null;
  readonly title: string;
  readonly authors: readonly string[];
  readonly className?: string;
  readonly tone?: 'dark' | 'light';
}

const COVER_PALETTES = [
  'from-indigo-900 via-slate-900 to-indigo-950',
  'from-emerald-900 via-teal-950 to-slate-950',
  'from-rose-900 via-red-950 to-slate-950',
  'from-amber-800 via-orange-950 to-stone-950',
  'from-cyan-900 via-sky-950 to-slate-950',
  'from-purple-900 via-fuchsia-950 to-slate-950',
  'from-teal-900 via-emerald-950 to-slate-950',
  'from-blue-900 via-indigo-950 to-slate-950',
] as const;

function pickPaletteClass(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % COVER_PALETTES.length;
  return COVER_PALETTES[index] ?? COVER_PALETTES[0];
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

  const palette = pickPaletteClass(title);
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
