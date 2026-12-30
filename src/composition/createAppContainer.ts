import { HttpAuthAdapter } from '../adapters/api/HttpAuthAdapter';
import { HttpCloudLibrarySyncAdapter } from '../adapters/api/HttpCloudLibrarySyncAdapter';
import { HttpPostsAdapter } from '../adapters/api/HttpPostsAdapter';
import { HttpSocialAdapter } from '../adapters/api/HttpSocialAdapter';
import { BrowserCoverCacheAdapter } from '../adapters/cache/BrowserCoverCacheAdapter';
import { CompositeBookCatalogAdapter } from '../adapters/catalog/CompositeBookCatalogAdapter';
import { GoogleBooksCatalogAdapter } from '../adapters/catalog/GoogleBooksCatalogAdapter';
import { IsbnIoCatalogAdapter } from '../adapters/catalog/IsbnIoCatalogAdapter';
import { OpenLibraryCatalogAdapter } from '../adapters/catalog/OpenLibraryCatalogAdapter';
import { WasmBarcodeScannerAdapter } from '../adapters/scanner/WasmBarcodeScannerAdapter';
import { LocalStorageLibraryRepository } from '../adapters/storage/LocalStorageLibraryRepository';
import { LocalStorageSyncStateAdapter } from '../adapters/storage/LocalStorageSyncStateAdapter';
import { BrowserHapticsAdapter } from '../adapters/system/BrowserHapticsAdapter';
import { CryptoIdGeneratorAdapter } from '../adapters/system/CryptoIdGeneratorAdapter';
import { LocalStorageAppMetadataAdapter } from '../adapters/system/LocalStorageAppMetadataAdapter';
import {
  LocalStorageThemePreferenceAdapter,
  LocalThemeEntitlementAdapter,
} from '../adapters/system/LocalStorageThemeAdapter';
import { PwaAppUpdateAdapter } from '../adapters/system/PwaAppUpdateAdapter';
import { SystemClockAdapter } from '../adapters/system/SystemClockAdapter';
import { AuthService } from '../application/AuthService';
import { DEFAULT_OWNER_ID, LibraryService } from '../application/LibraryService';
import { LibrarySyncService } from '../application/LibrarySyncService';
import { PostsService } from '../application/PostsService';
import { SocialService } from '../application/SocialService';
import { ThemeService } from '../application/ThemeService';
import { createPreviewSeedLibrary } from '../domain/previewSeed';
import type { AppBuildInfo, AppMetadataPort } from '../ports/AppMetadataPort';
import type { AppUpdatePort } from '../ports/AppUpdatePort';
import type { BarcodeScannerPort } from '../ports/BarcodeScannerPort';
import type { CoverCachePort } from '../ports/CoverCachePort';
import type { HapticsPort } from '../ports/HapticsPort';
import { isPreviewEnvironment } from './previewEnvironment';

export interface AppContainer {
  readonly libraryService: LibraryService;
  readonly themeService: ThemeService;
  readonly authService?: AuthService;
  readonly syncService?: LibrarySyncService;
  readonly socialService?: SocialService;
  readonly postsService?: PostsService;
  readonly barcodeScanner: BarcodeScannerPort;
  readonly haptics: HapticsPort;
  readonly appMetadata: AppMetadataPort;
  readonly appUpdater: AppUpdatePort;
  readonly coverCache: CoverCachePort;
  readonly isPreview: boolean;
}

export interface CreateAppContainerOptions {
  readonly appUpdater?: AppUpdatePort;
  readonly isPreview?: boolean;
}

function resolveBuildInfo(clock: SystemClockAdapter): AppBuildInfo {
  return {
    version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0',
    buildId: typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev',
    releasedAt:
      typeof __APP_RELEASED_AT__ !== 'undefined' ? __APP_RELEASED_AT__ : clock.nowIso(),
  };
}

export function createAppContainer(options?: CreateAppContainerOptions): AppContainer {
  const isPreview = options?.isPreview ?? isPreviewEnvironment();
  const repository = new LocalStorageLibraryRepository();
  const catalog = new CompositeBookCatalogAdapter([
    new OpenLibraryCatalogAdapter(),
    new IsbnIoCatalogAdapter(),
    new GoogleBooksCatalogAdapter(),
  ]);
  const barcodeScanner = new WasmBarcodeScannerAdapter();
  const clock = new SystemClockAdapter();
  const idGenerator = new CryptoIdGeneratorAdapter();
  const haptics = new BrowserHapticsAdapter();
  const appMetadata = new LocalStorageAppMetadataAdapter(resolveBuildInfo(clock), clock);
  const appUpdater = options?.appUpdater ?? new PwaAppUpdateAdapter(null);
  const coverCache = new BrowserCoverCacheAdapter();
  const themePreference = new LocalStorageThemePreferenceAdapter();
  const themeEntitlement = new LocalThemeEntitlementAdapter();
  const themeService = new ThemeService({
    preferencePort: themePreference,
    entitlementPort: themeEntitlement,
  });

  const libraryService = new LibraryService({
    repository,
    catalog,
    clock,
    idGenerator,
    ownerId: DEFAULT_OWNER_ID,
    createInitialLibrary: isPreview ? createPreviewSeedLibrary : undefined,
  });
  const authService = new AuthService(new HttpAuthAdapter());
  const syncService = new LibrarySyncService({
    authService,
    libraryService,
    syncPort: new HttpCloudLibrarySyncAdapter(),
    syncStateStorage: new LocalStorageSyncStateAdapter(),
    clock,
    idGenerator,
  });
  const socialService = new SocialService({
    socialPort: new HttpSocialAdapter(),
    authService,
  });
  const postsService = new PostsService({
    postsPort: new HttpPostsAdapter(),
    authService,
  });

  return {
    libraryService,
    themeService,
    authService,
    syncService,
    socialService,
    postsService,
    barcodeScanner,
    haptics,
    appMetadata,
    appUpdater,
    coverCache,
    isPreview,
  };
}
