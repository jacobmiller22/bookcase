import React from 'react';
import { BookOpen } from 'lucide-react';
import { useThemeId } from '../../composition/AppContext';
import { useResolvedCoverUrl } from './useResolvedCoverUrl';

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
  sm: { box: 'h-12 w-9', icon: 'h-4 w-4' },
  md: { box: 'h-20 w-14', icon: 'h-6 w-6' },
  lg: { box: 'h-28 w-20', icon: 'h-7 w-7' },
};

export const BookCover: React.FC<BookCoverProps> = ({
  coverUrl,
  title,
  size = 'sm',
  className = '',
}) => {
  const themeId = useThemeId();
  const isPixelTheme = themeId === 'pixel-rpg';
  const { resolvedUrl } = useResolvedCoverUrl(coverUrl);

  const { box, icon } = SIZE_CLASSES[size];
  const radiusClass = isPixelTheme
    ? 'rounded-[var(--theme-radius-card)] border-2'
    : 'rounded-[var(--theme-radius-card)] border';
  const baseClass = `shrink-0 border-[color:var(--theme-border-subtle)] bg-[color:var(--theme-bg-panel-muted)] ${radiusClass} ${box} ${className}`.trim();

  if (!coverUrl) {
    return (
      <div
        className={`flex items-center justify-center text-[color:var(--theme-text-muted)] ${baseClass}`}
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
      className={`object-cover ${baseClass}`.trim()}
    />
  );
};
