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
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 shadow-xs">
        <Users className="h-8 w-8" />
      </div>
      <h2 className="mt-4 text-lg font-semibold tracking-tight text-slate-900">
        Social
      </h2>
      <p className="mt-1 text-sm font-medium text-slate-600">
        Coming in a future release.
      </p>
      <p className="mt-2 max-w-xs text-xs leading-relaxed text-slate-500">
        Follow friends, share shelves, and see what everyone is reading.
      </p>
      <button
        type="button"
        onClick={onBackToLibrary}
        data-testid="social-back-to-library"
        className="mt-5 min-h-[44px] rounded-xl px-4 text-sm font-semibold text-[#007AFF] transition-colors hover:bg-[#007AFF]/10 active:bg-[#007AFF]/15"
      >
        Back to {libraryName}
      </button>
    </div>
  );
};
