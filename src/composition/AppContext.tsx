import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { LibraryService } from '../application/LibraryService';
import type { ThemeService } from '../application/ThemeService';
import type { Library } from '../domain/models';
import { getThemeDefinition, type ThemeDefinition, type ThemeId } from '../domain/themes';
import type { AppInstallMetadata } from '../ports/AppMetadataPort';
import type { AppUpdatePort } from '../ports/AppUpdatePort';
import type { BarcodeScannerPort } from '../ports/BarcodeScannerPort';
import type { CoverCachePort } from '../ports/CoverCachePort';
import type { HapticsPort } from '../ports/HapticsPort';
import { createAppContainer, type AppContainer } from './createAppContainer';

const AppContainerContext = createContext<AppContainer | null>(null);

export interface AppProviderProps {
  readonly children: ReactNode;
  readonly container?: AppContainer;
}

function ThemeDocumentSync({ themeService }: { readonly themeService: ThemeService }) {
  const themeId = useSyncExternalStore(
    (onStoreChange) => themeService.subscribe(onStoreChange),
    () => themeService.getActiveThemeId(),
  );
  const theme = getThemeDefinition(themeId);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }

    document.documentElement.dataset.theme = theme.id;

    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', theme.metaThemeColor);
    }

    const statusBarMeta = document.querySelector(
      'meta[name="apple-mobile-web-app-status-bar-style"]',
    );
    if (statusBarMeta) {
      statusBarMeta.setAttribute('content', theme.statusBarStyle);
    }
  }, [theme]);

  return null;
}

export function AppProvider({ children, container }: AppProviderProps) {
  const value = useMemo(() => container ?? createAppContainer(), [container]);
  return (
    <AppContainerContext.Provider value={value}>
      <ThemeDocumentSync themeService={value.themeService} />
      {children}
    </AppContainerContext.Provider>
  );
}

function useAppContainer(): AppContainer {
  const container = useContext(AppContainerContext);
  if (!container) {
    throw new Error('useAppContainer must be used within an AppProvider.');
  }
  return container;
}

export function useLibraryService(): LibraryService {
  return useAppContainer().libraryService;
}

export function useThemeService(): ThemeService {
  return useAppContainer().themeService;
}

export function useThemeId(): ThemeId {
  const themeService = useThemeService();
  return useSyncExternalStore(
    (onStoreChange) => themeService.subscribe(onStoreChange),
    () => themeService.getActiveThemeId(),
  );
}

export function useTheme(): ThemeDefinition {
  const themeId = useThemeId();
  return getThemeDefinition(themeId);
}

export function useBarcodeScanner(): BarcodeScannerPort {
  return useAppContainer().barcodeScanner;
}

export function useHaptics(): HapticsPort {
  return useAppContainer().haptics;
}

export function useAppMetadata(): AppInstallMetadata {
  return useAppContainer().appMetadata.getMetadata();
}

export function useAppUpdater(): AppUpdatePort {
  return useAppContainer().appUpdater;
}

export function useCoverCache(): CoverCachePort {
  return useAppContainer().coverCache;
}

export function useIsPreview(): boolean {
  return useAppContainer().isPreview;
}

export function useLibrary(): Library {
  const libraryService = useLibraryService();
  return useSyncExternalStore(
    (onStoreChange) => libraryService.subscribe(onStoreChange),
    () => libraryService.getLibrary(),
  );
}
