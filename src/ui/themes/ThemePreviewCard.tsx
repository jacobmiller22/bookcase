import { Lock } from 'lucide-react';
import type { ThemeCatalogEntry } from '../../domain/themes';

export interface ThemePreviewCardProps {
  readonly entry: ThemeCatalogEntry;
  readonly isActive: boolean;
  readonly onSelect: (entry: ThemeCatalogEntry) => void;
}

export function ThemePreviewCard({
  entry,
  isActive,
  onSelect,
}: ThemePreviewCardProps) {
  const { previewSwatches } = entry;
  const isPixel = entry.id === 'pixel-rpg';

  return (
    <button
      type="button"
      data-testid={`theme-option-${entry.id}`}
      aria-pressed={isActive}
      data-unlocked={entry.unlocked}
      onClick={() => onSelect(entry)}
      className="group flex w-full flex-col gap-3 p-3.5 text-left transition-all"
      style={{
        backgroundColor: previewSwatches.surface,
        color: previewSwatches.text,
        border: `${isPixel ? '2px' : '1px'} solid ${
          isActive ? previewSwatches.accent : 'rgba(255,255,255,0.16)'
        }`,
        borderRadius: isPixel ? '2px' : '0.75rem',
        boxShadow: isActive
          ? `0 0 0 1px ${previewSwatches.accent}`
          : isPixel
            ? '3px 3px 0 #110b1b'
            : '0 6px 16px -6px rgba(0,0,0,0.6)',
      }}
    >
      {/* Miniature stylized shelf preview */}
      <div
        className="relative flex h-16 w-full items-end gap-1.5 overflow-hidden px-3 pt-2 pb-0"
        style={{
          backgroundColor: previewSwatches.background,
          borderRadius: isPixel ? '2px' : '0.5rem',
          border: `1px solid ${previewSwatches.shelfWood}`,
        }}
      >
        <div
          className="h-9 w-2.5 shrink-0"
          style={{
            backgroundColor: previewSwatches.accent,
            borderRadius: isPixel ? '0px' : '2px 2px 0 0',
          }}
        />
        <div
          className="h-11 w-3 shrink-0"
          style={{
            backgroundColor: previewSwatches.shelfWood,
            borderRadius: isPixel ? '0px' : '2px 2px 0 0',
          }}
        />
        <div
          className="h-8 w-2.5 shrink-0 opacity-85"
          style={{
            backgroundColor: previewSwatches.text,
            borderRadius: isPixel ? '0px' : '2px 2px 0 0',
          }}
        />
        <div
          className="h-10 w-3 shrink-0 opacity-70"
          style={{
            backgroundColor: previewSwatches.accent,
            borderRadius: isPixel ? '0px' : '2px 2px 0 0',
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-2"
          style={{ backgroundColor: previewSwatches.shelfWood }}
        />
      </div>

      {/* Metadata & Status */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div
            className="text-sm font-bold tracking-tight"
            style={{
              fontFamily: isPixel
                ? "'Silkscreen', ui-monospace, monospace"
                : "'Cormorant Garamond', Georgia, serif",
              fontSize: isPixel ? '0.85rem' : '1.05rem',
            }}
          >
            {entry.name}
          </div>
          <p className="mt-0.5 text-xs opacity-80">{entry.tagline}</p>
        </div>

        {!entry.unlocked ? (
          <span
            className="inline-flex shrink-0 items-center gap-1 px-2 py-0.5 text-[11px] font-semibold"
            style={{
              backgroundColor: 'rgba(0,0,0,0.35)',
              borderRadius: isPixel ? '2px' : '9999px',
            }}
          >
            <Lock className="h-3 w-3" />
            Locked
          </span>
        ) : isActive ? (
          <span
            className="inline-flex shrink-0 items-center px-2 py-0.5 text-[11px] font-semibold"
            style={{
              backgroundColor: previewSwatches.accent,
              color: previewSwatches.background,
              borderRadius: isPixel ? '2px' : '9999px',
            }}
          >
            {isPixel ? 'EQUIPPED' : 'Active'}
          </span>
        ) : null}
      </div>
    </button>
  );
}
