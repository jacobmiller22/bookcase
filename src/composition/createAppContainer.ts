import { BrowserCoverCacheAdapter } from '../adapters/cache/BrowserCoverCacheAdapter';
import { CompositeBookCatalogAdapter } from '../adapters/catalog/CompositeBookCatalogAdapter';
import { GoogleBooksCatalogAdapter } from '../adapters/catalog/GoogleBooksCatalogAdapter';
import { IsbnIoCatalogAdapter } from '../adapters/catalog/IsbnIoCatalogAdapter';
import { OpenLibraryCatalogAdapter } from '../adapters/catalog/OpenLibraryCatalogAdapter';
import { WasmBarcodeScannerAdapter } from '../adapters/scanner/WasmBarcodeScannerAdapter';
import { LocalStorageLibraryRepository } from '../adapters/storage/LocalStorageLibraryRepository';
import { BrowserHapticsAdapter } from '../adapters/system/BrowserHapticsAdapter';
import { CryptoIdGeneratorAdapter } from '../adapters/system/CryptoIdGeneratorAdapter';
import { LocalStorageAppMetadataAdapter } from '../adapters/system/LocalStorageAppMetadataAdapter';
import {
  LocalStorageThemePreferenceAdapter,
  LocalThemeEntitlementAdapter,
} from '../adapters/system/LocalStorageThemeAdapter';
import { PwaAppUpdateAdapter } from '../adapters/system/PwaAppUpdateAdapter';
import { SystemClockAdapter } from '../adapters/system/SystemClockAdapter';
import { DEFAULT_OWNER_ID, LibraryService } from '../application/LibraryService';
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

  return {
    libraryService,
    themeService,
    barcodeScanner,
    haptics,
    appMetadata,
    appUpdater,
    coverCache,
    isPreview,
  };
}
