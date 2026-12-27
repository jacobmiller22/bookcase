import { BrowserCoverCacheAdapter } from '../adapters/cache/BrowserCoverCacheAdapter';
import { OpenLibraryCatalogAdapter } from '../adapters/catalog/OpenLibraryCatalogAdapter';
import { WasmBarcodeScannerAdapter } from '../adapters/scanner/WasmBarcodeScannerAdapter';
import { LocalStorageLibraryRepository } from '../adapters/storage/LocalStorageLibraryRepository';
import { BrowserHapticsAdapter } from '../adapters/system/BrowserHapticsAdapter';
import { CryptoIdGeneratorAdapter } from '../adapters/system/CryptoIdGeneratorAdapter';
import { LocalStorageAppMetadataAdapter } from '../adapters/system/LocalStorageAppMetadataAdapter';
import { SystemClockAdapter } from '../adapters/system/SystemClockAdapter';
import { DEFAULT_OWNER_ID, LibraryService } from '../application/LibraryService';
import type { AppBuildInfo, AppMetadataPort } from '../ports/AppMetadataPort';
import type { BarcodeScannerPort } from '../ports/BarcodeScannerPort';
import type { CoverCachePort } from '../ports/CoverCachePort';
import type { HapticsPort } from '../ports/HapticsPort';

export interface AppContainer {
  readonly libraryService: LibraryService;
  readonly barcodeScanner: BarcodeScannerPort;
  readonly haptics: HapticsPort;
  readonly appMetadata: AppMetadataPort;
  readonly coverCache: CoverCachePort;
}

function resolveBuildInfo(clock: SystemClockAdapter): AppBuildInfo {
  return {
    version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0',
    buildId: typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev',
    releasedAt:
      typeof __APP_RELEASED_AT__ !== 'undefined' ? __APP_RELEASED_AT__ : clock.nowIso(),
  };
}

export function createAppContainer(): AppContainer {
  const repository = new LocalStorageLibraryRepository();
  const catalog = new OpenLibraryCatalogAdapter();
  const barcodeScanner = new WasmBarcodeScannerAdapter();
  const clock = new SystemClockAdapter();
  const idGenerator = new CryptoIdGeneratorAdapter();
  const haptics = new BrowserHapticsAdapter();
  const appMetadata = new LocalStorageAppMetadataAdapter(resolveBuildInfo(clock), clock);
  const coverCache = new BrowserCoverCacheAdapter();

  const libraryService = new LibraryService({
    repository,
    catalog,
    clock,
    idGenerator,
    ownerId: DEFAULT_OWNER_ID,
  });

  return {
    libraryService,
    barcodeScanner,
    haptics,
    appMetadata,
    coverCache,
  };
}
