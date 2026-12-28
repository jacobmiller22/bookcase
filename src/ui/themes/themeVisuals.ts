import type { ThemeId } from '../../domain/themes';

export type ProgressBarVariant = 'silk' | 'xp-segmented';
export type SidebarMarkerVariant = 'pip' | 'rpg-cursor';
export type ScannerReticleVariant = 'optical-brass' | 'pixel-hud';

export interface ThemeVisualConfig {
  readonly id: ThemeId;
  readonly progressBarVariant: ProgressBarVariant;
  readonly sidebarMarker: SidebarMarkerVariant;
  readonly scannerReticle: ScannerReticleVariant;
  readonly statusPillClasses: {
    readonly reading: string;
    readonly completed: string;
    readonly unread: string;
  };
  readonly emptyStateCopy: {
    readonly noBooksTitle: string;
    readonly noBooksHint: string;
    readonly noShelvesTitle: string;
  };
  readonly toastClassName: string;
}

const THEME_VISUALS: Readonly<Record<ThemeId, ThemeVisualConfig>> = {
  'dark-academia': {
    id: 'dark-academia',
    progressBarVariant: 'silk',
    sidebarMarker: 'pip',
    scannerReticle: 'optical-brass',
    statusPillClasses: {
      reading:
        'border border-[var(--theme-status-reading)]/45 bg-[var(--theme-status-reading)]/15 text-[var(--theme-status-reading)]',
      completed:
        'border border-[var(--theme-status-completed)]/45 bg-[var(--theme-status-completed)]/15 text-[var(--theme-status-completed)]',
      unread:
        'border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-text-muted)]',
    },
    emptyStateCopy: {
      noBooksTitle: 'This shelf awaits its first volume',
      noBooksHint: 'Scan an ISBN or catalog a book to fill this shelf.',
      noShelvesTitle: 'No shelves in this bookcase yet',
    },
    toastClassName:
      'theme-panel border-[var(--theme-border-strong)] text-[var(--theme-text-primary)]',
  },
  'pixel-rpg': {
    id: 'pixel-rpg',
    progressBarVariant: 'xp-segmented',
    sidebarMarker: 'rpg-cursor',
    scannerReticle: 'pixel-hud',
    statusPillClasses: {
      reading:
        'border-2 border-[var(--theme-status-reading)] bg-[var(--theme-status-reading)]/15 text-[var(--theme-status-reading)]',
      completed:
        'border-2 border-[var(--theme-status-completed)] bg-[var(--theme-status-completed)]/15 text-[var(--theme-status-completed)]',
      unread:
        'border-2 border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] text-[var(--theme-text-muted)]',
    },
    emptyStateCopy: {
      noBooksTitle: 'EMPTY TOME SLOT',
      noBooksHint: 'Scan an ISBN or add a tome to gain library XP.',
      noShelvesTitle: 'NO SHELF SLOTS EQUIPPED',
    },
    toastClassName:
      'theme-panel border-[var(--theme-accent-primary)] text-[var(--theme-text-primary)]',
  },
};

export function getThemeVisuals(themeId: ThemeId): ThemeVisualConfig {
  return THEME_VISUALS[themeId];
}
