import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  FakeBookCatalog,
  FixedClock,
  InMemoryAuthAdapter,
  InMemoryBookClubsAdapter,
  InMemoryCloudLibrarySyncAdapter,
  InMemoryFeedbackAdapter,
  InMemoryLibraryRepository,
  InMemoryPostsAdapter,
  InMemorySocialAdapter,
  InMemorySyncStateStorage,
  SequentialIdGenerator,
} from '../adapters/inMemory/InMemoryAdapters';
import { AuthService } from '../application/AuthService';
import {
  BookClubsService,
  type BookClubsInboxState,
} from '../application/BookClubsService';
import { DEFAULT_OWNER_ID, LibraryService } from '../application/LibraryService';
import { LibrarySyncService } from '../application/LibrarySyncService';
import { PostsService, type FeedState } from '../application/PostsService';
import {
  SocialService,
  type SocialInboxState,
} from '../application/SocialService';
import type { ThemeService } from '../application/ThemeService';
import type { AuthState } from '../domain/auth';
import type { Library } from '../domain/models';
import type { SyncState } from '../domain/sync';
import { getThemeDefinition, type ThemeDefinition, type ThemeId } from '../domain/themes';
import type { AppInstallMetadata } from '../ports/AppMetadataPort';
import type { AppUpdatePort } from '../ports/AppUpdatePort';
import type { BarcodeScannerPort } from '../ports/BarcodeScannerPort';
import type { CoverCachePort } from '../ports/CoverCachePort';
import type { FeedbackPort } from '../ports/FeedbackPort';
import type { HapticsPort } from '../ports/HapticsPort';
import { createAppContainer, type AppContainer } from './createAppContainer';

const AppContainerContext = createContext<AppContainer | null>(null);
const fallbackAuthService = new AuthService(new InMemoryAuthAdapter());
const fallbackSyncService = new LibrarySyncService({
  authService: fallbackAuthService,
  libraryService: new LibraryService({
    repository: new InMemoryLibraryRepository(),
    catalog: new FakeBookCatalog(),
    clock: new FixedClock(),
    idGenerator: new SequentialIdGenerator(),
    ownerId: DEFAULT_OWNER_ID,
  }),
  syncPort: new InMemoryCloudLibrarySyncAdapter(),
  syncStateStorage: new InMemorySyncStateStorage(),
  clock: new FixedClock(),
  idGenerator: new SequentialIdGenerator(),
});
const fallbackSocialService = new SocialService({
  socialPort: new InMemorySocialAdapter(),
  authService: fallbackAuthService,
});
const fallbackPostsService = new PostsService({
  postsPort: new InMemoryPostsAdapter(),
  authService: fallbackAuthService,
});
const fallbackFeedbackPort = new InMemoryFeedbackAdapter();
const fallbackBookClubsService = new BookClubsService({
  bookClubsPort: new InMemoryBookClubsAdapter(),
  authService: fallbackAuthService,
});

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

  useEffect(() => {
    void value.authService?.refresh();
  }, [value]);

  useEffect(() => {
    const syncService = value.syncService;
    const socialService = value.socialService;
    const bookClubsService = value.bookClubsService;
    if (!syncService && !socialService && !bookClubsService) return;

    const refreshSocialIfSignedIn = () => {
      const authState = value.authService?.getState();
      if (authState?.status === 'signed_in' && !authState.needsOnboarding) {
        if (typeof socialService?.refreshInbox === 'function') {
          void socialService.refreshInbox();
        }
        if (typeof bookClubsService?.refreshHub === 'function') {
          void bookClubsService.refreshHub();
        }
      }
    };

    const handleOnline = () => {
      void syncService?.syncNow();
      refreshSocialIfSignedIn();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void syncService?.flush();
      } else if (document.visibilityState === 'visible') {
        refreshSocialIfSignedIn();
      }
    };
    const handlePageHide = () => {
      void syncService?.flush();
    };

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [value]);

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

export function useAuthService(): AuthService {
  return useAppContainer().authService ?? fallbackAuthService;
}

export function useSyncService(): LibrarySyncService {
  return useAppContainer().syncService ?? fallbackSyncService;
}

export function useSocialService(): SocialService {
  return useAppContainer().socialService ?? fallbackSocialService;
}

export function usePostsService(): PostsService {
  return useAppContainer().postsService ?? fallbackPostsService;
}

export function useFeedbackPort(): FeedbackPort {
  return useAppContainer().feedbackPort ?? fallbackFeedbackPort;
}

export function useBookClubsService(): BookClubsService {
  return useAppContainer().bookClubsService ?? fallbackBookClubsService;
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

export function useAuth(): AuthState {
  const authService = useAuthService();
  return useSyncExternalStore(
    (onStoreChange) => authService.subscribe(onStoreChange),
    () => authService.getState(),
  );
}

export function useSyncState(): SyncState {
  const syncService = useSyncService();
  return useSyncExternalStore(
    (onStoreChange) => syncService.subscribe(onStoreChange),
    () => syncService.getState(),
  );
}

export function useSocialInbox(): SocialInboxState {
  const socialService = useSocialService();
  return useSyncExternalStore(
    (onStoreChange) => socialService.subscribe(onStoreChange),
    () => socialService.getInboxState(),
  );
}

export function useFeedState(): FeedState {
  const postsService = usePostsService();
  return useSyncExternalStore(
    (onStoreChange) => postsService.subscribe(onStoreChange),
    () => postsService.getFeedState(),
  );
}

export function useBookClubsInbox(): BookClubsInboxState {
  const bookClubsService = useBookClubsService();
  return useSyncExternalStore(
    (onStoreChange) => bookClubsService.subscribe(onStoreChange),
    () => bookClubsService.getInboxState(),
  );
}
