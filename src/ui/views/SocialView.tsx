import React from 'react';
import { Users } from 'lucide-react';

interface SocialViewProps {
  libraryName: string;
  onBackToLibrary: () => void;
}

export const SocialView: React.FC<SocialViewProps> = ({
  libraryName,
  onBackToLibrary,
}) => {
  return (
    <div
      className="flex min-h-[60dvh] flex-col items-center justify-center px-6 py-12 text-center"
      data-testid="social-view"
    >
      <div className="theme-card flex h-16 w-16 items-center justify-center text-[var(--theme-accent-primary)]">
        <Users className="h-8 w-8" />
      </div>
      <h2 className="type-heading mt-4 text-[var(--theme-text-primary)]">
        Social
      </h2>
      <p className="type-body mt-1 font-medium text-[var(--theme-text-secondary)]">
        Coming in a future release.
      </p>
      <p className="type-caption mt-2 max-w-xs text-[var(--theme-text-muted)]">
        Follow friends, share shelves, and see what everyone is reading.
      </p>
      <button
        type="button"
        onClick={onBackToLibrary}
        data-testid="social-back-to-library"
        className="theme-button-secondary type-control mt-5 min-h-[44px] px-4"
      >
        Back to {libraryName}
      </button>
    </div>
  );
};
