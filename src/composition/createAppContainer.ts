import { OpenLibraryCatalogAdapter } from '../adapters/catalog/OpenLibraryCatalogAdapter';
import { WasmBarcodeScannerAdapter } from '../adapters/scanner/WasmBarcodeScannerAdapter';
import { LocalStorageLibraryRepository } from '../adapters/storage/LocalStorageLibraryRepository';
import { CryptoIdGeneratorAdapter } from '../adapters/system/CryptoIdGeneratorAdapter';
import { SystemClockAdapter } from '../adapters/system/SystemClockAdapter';
import { DEFAULT_OWNER_ID, LibraryService } from '../application/LibraryService';
import type { BarcodeScannerPort } from '../ports/BarcodeScannerPort';

export interface AppContainer {
  readonly libraryService: LibraryService;
  readonly barcodeScanner: BarcodeScannerPort;
}

export function createAppContainer(): AppContainer {
  const repository = new LocalStorageLibraryRepository();
  const catalog = new OpenLibraryCatalogAdapter();
  const barcodeScanner = new WasmBarcodeScannerAdapter();
  const clock = new SystemClockAdapter();
  const idGenerator = new CryptoIdGeneratorAdapter();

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
  };
}
