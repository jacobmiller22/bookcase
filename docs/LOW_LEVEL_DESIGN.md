# Bookcase V0 — Low-Level Design (LLD)

**Architecture Style:** Hexagonal (Ports & Adapters)  
**Stack:** Vite + React + TypeScript (strict) + Tailwind CSS v4 + `vite-plugin-pwa` + `barcode-detector`  
**Testing:** Vitest + Testing Library + Playwright  
**Online Mode Blueprint:** [Online Mode Architecture & Design](./ONLINE_MODE_DESIGN.md)

---

## 1. System Architecture

Bookcase V0 strictly isolates business logic from browser APIs, persistence, network I/O, and React UI. All dependencies point inward toward `src/domain` and `src/ports`.

```mermaid
flowchart LR
    UI["src/ui (Thin iPhone-First React + Tailwind PWA)"] --> COMP["src/composition (DI Container)"]
    UI --> APP["src/application (LibraryService Use Cases)"]
    COMP --> APP
    COMP --> ADAPTERS["src/adapters (LocalStorage, OpenLibrary, CoverCache, WASM Scanner)"]
    APP --> PORTS["src/ports (Repository, Catalog, CoverCache, Scanner, Clock, Id)"]
    APP --> DOMAIN["src/domain (Pure Entities, Value Objects, Invariants)"]
    PORTS --> DOMAIN
    ADAPTERS --> PORTS
    ADAPTERS --> DOMAIN
```

### 1.1 Layer Dependency Matrix & Mechanical Enforcement

| Layer | Allowed Imports | Strictly Forbidden |
| :--- | :--- | :--- |
| `src/domain` | `src/domain` only (pure TypeScript) | `ports`, `application`, `adapters`, `composition`, `ui`, `react`, browser globals (`window`, `localStorage`, `fetch`, `navigator`) |
| `src/ports` | `src/domain`, `src/ports` | `application`, `adapters`, `composition`, `ui`, `react`, concrete I/O libs |
| `src/application` | `src/domain`, `src/ports`, `src/application` | `adapters`, `composition`, `ui`, `react`, browser globals |
| `src/adapters` | `src/domain`, `src/ports`, `src/adapters`, concrete I/O libs | `application`, `composition`, `ui`, `react` |
| `src/composition` | `domain`, `ports`, `application`, `adapters` | `ui` |
| `src/ui` | `src/domain` (types/read helpers), `src/application`, `src/ui`, `react` | `src/adapters` (receives services only via `src/composition` React Context) |

Enforced in `eslint.config.js` via scoped `no-restricted-imports` rules per directory:
- `src/domain/**` blocks `../ports/**`, `../application/**`, `../adapters/**`, `../composition/**`, `../ui/**`, `react`, `react-dom`, `barcode-detector`, `lucide-react`.
- `src/ports/**` blocks `../application/**`, `../adapters/**`, `../composition/**`, `../ui/**`, `react`.
- `src/application/**` blocks `../adapters/**`, `../composition/**`, `../ui/**`, `react`.
- `src/adapters/**` blocks `../application/**`, `../composition/**`, `../ui/**`, `react`.
- `src/ui/**` blocks `../adapters/**`.

---

## 2. Tech Stack & Project Layout

- **Build & Runtime**: `vite`, `@vitejs/plugin-react`, `typescript`, `tailwindcss`, `@tailwindcss/vite`, `lucide-react`, `vite-plugin-pwa`, `@vitejs/plugin-basic-ssl` (enabled when `VITE_HTTPS=1`).
- **On-Device Barcode Decoding**: `barcode-detector` (ZXing-C++ WASM ponyfill).
- **Testing & Linting**: `vitest`, `jsdom`, `@testing-library/react`, `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `@playwright/test`.

```text
bookcase/
├── docs/
│   ├── PRD.md
│   └── LOW_LEVEL_DESIGN.md
├── public/
│   ├── apple-touch-icon-180.png
│   ├── icon-192.png
│   └── icon-512.png
├── src/
│   ├── domain/
│   │   ├── models.ts
│   │   ├── errors.ts
│   │   ├── isbn.ts
│   │   ├── reading.ts
│   │   ├── migrations.ts
│   │   ├── libraryOperations.ts
│   │   └── __tests__/
│   │       ├── isbn.test.ts
│   │       ├── reading.test.ts
│   │       ├── migrations.test.ts
│   │       └── libraryOperations.test.ts
│   ├── ports/
│   │   ├── LibraryRepositoryPort.ts
│   │   ├── BookCatalogPort.ts
│   │   ├── CoverCachePort.ts
│   │   ├── BarcodeScannerPort.ts
│   │   └── SystemPorts.ts
│   ├── application/
│   │   ├── LibraryService.ts
│   │   └── __tests__/
│   │       └── LibraryService.test.ts
│   ├── adapters/
│   │   ├── cache/BrowserCoverCacheAdapter.ts
│   │   ├── cache/optimizeCoverImage.ts
│   │   ├── storage/LocalStorageLibraryRepository.ts
│   │   ├── catalog/OpenLibraryCatalogAdapter.ts
│   │   ├── scanner/WasmBarcodeScannerAdapter.ts
│   │   ├── system/SystemClockAdapter.ts
│   │   ├── system/CryptoIdGeneratorAdapter.ts
│   │   ├── inMemory/InMemoryAdapters.ts
│   │   └── __tests__/
│   │       ├── BrowserCoverCacheAdapter.test.ts
│   │       ├── LocalStorageLibraryRepository.test.ts
│   │       ├── OpenLibraryCatalogAdapter.test.ts
│   │       └── optimizeCoverImage.test.ts
│   ├── composition/
│   │   ├── createAppContainer.ts
│   │   └── AppContext.tsx
│   ├── ui/
│   │   ├── App.tsx
│   │   ├── tabs/
│   │   │   ├── LibraryTab.tsx
│   │   │   ├── ScanTab.tsx
│   │   │   ├── SearchTab.tsx
│   │   │   └── UnorganizedTab.tsx
│   │   └── components/
│   │       ├── BookCover.tsx
│   │       ├── ShelfPickerSheet.tsx
│   │       ├── BookDetailSheet.tsx
│   │       ├── DuplicateBookSheet.tsx
│   │       ├── ManualBookSheet.tsx
│   │       ├── DeleteConfirmSheet.tsx
│   │       ├── SettingsSheet.tsx
│   │       └── __tests__/
│   │           └── BookCover.test.tsx
│   └── main.tsx
├── tests/e2e/
│   └── bookcase.spec.ts
├── index.html
├── package.json
├── tsconfig.json
├── eslint.config.js
├── vite.config.ts
├── vitest.config.ts
└── playwright.config.ts
```

---

## 3. Domain Model & Error Types

### 3.1 `src/domain/models.ts`

> Named `BookCase` in TypeScript (displayed as **Case** in UI) to avoid collision with the JavaScript reserved keyword `case`.

```ts
export interface Library {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly cases: readonly BookCase[];
  readonly books: readonly LibraryBook[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BookCase {
  readonly id: string;
  readonly name: string;
  readonly order: number;
  readonly shelves: readonly Shelf[];
}

export interface Shelf {
  readonly id: string;
  readonly caseId: string;
  readonly name: string;
  readonly order: number;
}

export interface ShelfPlacement {
  readonly caseId: string;
  readonly shelfId: string;
  /** Gap-tolerant physical order on the shelf (append-only in V0, ready for V1 ordering). */
  readonly position: number;
}

export const CURRENT_SCHEMA_VERSION = 2;

export type ReadingStatus = 'unread' | 'reading' | 'read' | 'dnf';

export type ReadingProgress =
  | { readonly unit: 'percentage'; readonly value: number }
  | { readonly unit: 'chapter'; readonly current: number; readonly total: number | null }
  | { readonly unit: 'page'; readonly current: number; readonly total: number | null };

export interface ReadingState {
  readonly status: ReadingStatus;
  readonly progress: ReadingProgress | null;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly updatedAt: string | null;
}

export interface LibraryBook {
  readonly id: string; // Unique per physical copy
  readonly isbn13: string | null;
  readonly isbn10: string | null;
  readonly title: string;
  readonly authors: readonly string[];
  readonly coverUrl: string | null;
  readonly publishedYear: number | null;
  readonly pageCount: number | null;
  readonly placement: ShelfPlacement | null; // null => Unorganized
  readonly reading: ReadingState;
  readonly addedAt: string;
}

export interface CatalogBook {
  readonly isbn13: string | null;
  readonly isbn10: string | null;
  readonly title: string;
  readonly authors: readonly string[];
  readonly coverUrl: string | null;
  readonly publishedYear: number | null;
  readonly pageCount: number | null;
  readonly source: 'open-library' | 'manual';
}

export type DeleteBookHandling = 'unassign' | 'delete';

export interface BookLocationSummary {
  readonly book: LibraryBook;
  readonly location: {
    readonly caseId: string;
    readonly caseName: string;
    readonly shelfId: string;
    readonly shelfName: string;
    readonly position: number;
  } | null; // null => Unorganized
}

export interface NormalizedIsbn {
  readonly isbn13: string;
  readonly isbn10: string | null;
}
```

### 3.2 `src/domain/errors.ts`

```ts
export class DomainError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidIsbnError extends DomainError {
  constructor(raw: string) {
    super(`Invalid ISBN: "${raw}"`, 'INVALID_ISBN');
  }
}

export class CaseNotFoundError extends DomainError {
  constructor(caseId: string) {
    super(`Case not found: ${caseId}`, 'CASE_NOT_FOUND');
  }
}

export class ShelfNotFoundError extends DomainError {
  constructor(caseId: string, shelfId: string) {
    super(`Shelf not found: ${shelfId} in case ${caseId}`, 'SHELF_NOT_FOUND');
  }
}

export class BookNotFoundError extends DomainError {
  constructor(bookId: string) {
    super(`Book not found: ${bookId}`, 'BOOK_NOT_FOUND');
  }
}

export class InvalidNameError extends DomainError {
  constructor(entity: string) {
    super(`${entity} name cannot be empty`, 'INVALID_NAME');
  }
}

export class InvalidLibrarySnapshotError extends DomainError {
  constructor(reason: string) {
    super(`Invalid library snapshot: ${reason}`, 'INVALID_LIBRARY_SNAPSHOT');
  }
}
```

---

## 4. Domain Algorithms & Pure Operations

### 4.1 `src/domain/isbn.ts`
- `stripIsbnFormatting(raw: string): string` — removes hyphens, spaces, and uppercases `x`.
- `isValidIsbn13(code: string): boolean` — verifies 13 digits and weighted mod-10 checksum (`sum(d[i] * (i % 2 === 0 ? 1 : 3)) % 10 === 0`).
- `isValidIsbn10(code: string): boolean` — verifies 9 digits + check digit (`0-9` or `X` = 10) with `sum(d[i] * (10 - i)) % 11 === 0`.
- `isbn10ToIsbn13(isbn10: string): string` — prepends `978` to the first 9 digits and computes the ISBN-13 check digit.
- `normalizeIsbn(raw: string): NormalizedIsbn | null` — accepts ISBN-13 (returns `{ isbn13, isbn10: null }`) or ISBN-10 (returns `{ isbn13: isbn10ToIsbn13(clean), isbn10: clean }`); returns `null` if invalid.

### 4.2 `src/domain/libraryOperations.ts`
All functions are pure and return a new immutable `Library` (updating `updatedAt = now` on mutations):
- `createEmptyLibrary({ id, ownerId, name, now }): Library`
- `renameLibrary(library, { name, now }): Library`
- `getDefaultCaseName(library): string` — returns `library.defaultCaseName` (trimmed) or `'Unorganized'`.
- `renameDefaultCase(library, { name, now }): Library` — validates non-empty name and updates `defaultCaseName`.
- `createCase(library, { id, name, initialShelfNames?, shelfIds?, now }): Library` — trims/validates non-empty name; appends with `order = maxCaseOrder + 1`. Optionally creates initial shelves in the same atomic transition.
- `renameCase(library, { caseId, name, now }): Library`
- `deleteCase(library, { caseId, bookHandling, now }): Library` — throws `CannotDeleteDefaultCaseError` if `caseId === DEFAULT_UNORGANIZED_CASE_ID`.
  - `'unassign'`: sets `placement = null` for all books where `book.placement?.caseId === caseId`.
  - `'delete'`: filters out all books where `book.placement?.caseId === caseId`.
- `addShelf(library, { caseId, shelfId, name, now }): Library` — validates non-empty name; appends shelf with `order = maxShelfOrder + 1`.
- `renameShelf(library, { caseId, shelfId, name, now }): Library`
- `deleteShelf(library, { caseId, shelfId, bookHandling, now }): Library`
  - `'unassign'`: sets `placement = null` for books on `(caseId, shelfId)`.
  - `'delete'`: removes books on `(caseId, shelfId)`.
- `nextShelfPosition(library, caseId, shelfId): number` — computes `max(position) + 1` across books on `(caseId, shelfId)`, returning `1` if empty.
- `addBookToLibrary(library, { bookId, catalogBook, target?, now }): Library`
  - If `target` (`{ caseId, shelfId }`) is provided, asserts Case & Shelf exist and sets `placement = { caseId, shelfId, position: nextShelfPosition(library, caseId, shelfId) }`; otherwise `placement = null`.
- `placeBookOnShelf(library, { bookId, caseId, shelfId, now }): Library`
  - Moves any existing book (unorganized or on another shelf) to `{ caseId, shelfId, position: nextShelfPosition(...) }`. Does **not** shift sibling positions on the source shelf.
- `unassignBook(library, { bookId, now }): Library` — sets `placement = null`.
- `removeBook(library, { bookId, now }): Library` — removes the physical copy.
- `findDuplicateBooks(library, { isbn13?, isbn10?, title?, authors? }): readonly BookLocationSummary[]`
  - Primary match: normalized `isbn13` equality.
  - Fallback match (when no ISBN): case-insensitive trimmed `title` + normalized first author equality.
- `resolveBookLocation(library, book): BookLocationSummary`
- `searchLibraryBooks(library, query): readonly BookLocationSummary[]` — case-insensitive substring match on `title`, `authors`, `isbn13`, `isbn10`.
- `getBooksOnShelf(library, caseId, shelfId): readonly LibraryBook[]` — sorted ascending by `placement.position`.
- `getUnorganizedBooks(library): readonly LibraryBook[]` — `placement === null`, sorted descending by `addedAt`.
- `setBookReadingStatus(library, { bookId, status, now }): Library` — transitions `reading` state (`unread`, `reading`, `read`, `dnf`) via `src/domain/reading.ts`.
- `updateBookReadingProgress(library, { bookId, progress, now }): Library` — normalizes `%`, `chapter`, or `page` progress (auto-filling `page.total` from `book.pageCount`), auto-promotes `unread -> reading`, and auto-completes `read` at 100% / `current === total`.
- `updateBookPageCount(library, { bookId, pageCount, now }): Library` — validates and updates `book.pageCount`.
- `getBooksByReadingStatus(library, status): readonly BookLocationSummary[]` & `getReadingStats(library): ReadingStats` & `filterLibraryBooks(library, filter): readonly BookLocationSummary[]`.
- `validateLibrarySnapshot(raw: unknown): Library` — verifies `schemaVersion === 2`, required fields, array types, non-negative integers for `order`/`position`, `pageCount` (`null` or integer `>= 1`), `reading` status/progress invariants, and referential integrity (every `placement` references an existing `caseId` + `shelfId`); throws `InvalidLibrarySnapshotError` on violation.
- `migrateLibrarySnapshot(raw: unknown): MigrationResult` (`src/domain/migrations.ts`) — losslessly migrates `schemaVersion: 1` snapshots to `schemaVersion: 2` (`pageCount: null`, default `unread` reading state) before validation.

---

## 5. Outbound Port Interfaces (`src/ports/`)

### 5.1 `LibraryRepositoryPort.ts`
```ts
export interface LibraryRepositoryPort {
  load(ownerId: string): Library | null;
  save(library: Library): void;
  exportJson(library: Library): string;
  parseImportJson(json: string): Library;
}
```

### 5.2 `BookCatalogPort.ts`
```ts
export type CatalogLookupResult =
  | { readonly status: 'found'; readonly book: CatalogBook }
  | { readonly status: 'not_found' }
  | { readonly status: 'offline_or_error'; readonly message: string };

export type CatalogSearchResult =
  | { readonly status: 'ok'; readonly books: readonly CatalogBook[] }
  | { readonly status: 'offline_or_error'; readonly message: string };

export interface BookCatalogPort {
  lookupByIsbn(isbn13: string, signal?: AbortSignal): Promise<CatalogLookupResult>;
  searchByTitle(query: string, signal?: AbortSignal): Promise<CatalogSearchResult>;
}
```

### 5.3 `BarcodeScannerPort.ts`
```ts
export interface ScannerError {
  readonly code: 'PERMISSION_DENIED' | 'UNSUPPORTED' | 'INSECURE_CONTEXT' | 'CAMERA_ERROR';
  readonly message: string;
}

export interface ScannerSession {
  stop(): void;
}

export interface BarcodeScannerCallbacks {
  onBarcode(rawValue: string): void;
  onError(error: ScannerError): void;
}

export interface BarcodeScannerPort {
  isSupported(): boolean;
  start(videoElement: HTMLVideoElement, callbacks: BarcodeScannerCallbacks): Promise<ScannerSession>;
}
```

### 5.4 `SystemPorts.ts`
```ts
export interface ClockPort {
  nowIso(): string;
}

export interface IdGeneratorPort {
  nextId(): string;
}
```

### 5.5 `CoverCachePort.ts`
```ts
export interface CoverCachePort {
  getCachedUrl(remoteUrl: string): string | null;
  resolveCoverUrl(remoteUrl: string): Promise<string | null>;
  prefetchCovers(remoteUrls: ReadonlyArray<string | null | undefined>): Promise<void>;
  clear(): Promise<void>;
}
```

---

## 6. Application Service Contract (`src/application/LibraryService.ts`)

`LibraryService` is framework-agnostic (zero React imports) and coordinates `domain` + `ports`.

### 6.1 State & Subscription
- `getLibrary(): Library`
- `subscribe(listener: (library: Library) => void): () => void`
- `getBookLocation(bookId: string): BookLocationSummary | null`
- `getBooksOnShelf(caseId: string, shelfId: string): readonly LibraryBook[]`
- `getUnorganizedBooks(): readonly LibraryBook[]`

### 6.2 Ingestion Return Contracts
```ts
export type ScanIsbnResult =
  | { readonly status: 'invalid_isbn'; readonly rawCode: string }
  | { readonly status: 'duplicate'; readonly matches: readonly BookLocationSummary[]; readonly isbn13: string; readonly isbn10: string | null }
  | { readonly status: 'ingested'; readonly book: LibraryBook }
  | { readonly status: 'needs_manual_entry'; readonly isbn13: string; readonly isbn10: string | null; readonly reason: 'not_found' | 'offline_or_error'; readonly message?: string };

export type IngestResult =
  | { readonly status: 'duplicate'; readonly matches: readonly BookLocationSummary[]; readonly catalogBook: CatalogBook }
  | { readonly status: 'ingested'; readonly book: LibraryBook };

export interface CatalogSearchItem {
  readonly catalogBook: CatalogBook;
  readonly existingMatches: readonly BookLocationSummary[];
}
```

### 6.3 Methods
- **Library / Case / Shelf**: `renameLibrary(name)`, `createCase(name, initialShelfNames?)`, `renameCase(caseId, name)`, `deleteCase(caseId, bookHandling)`, `addShelf(caseId, name)`, `renameShelf(caseId, shelfId, name)`, `deleteShelf(caseId, shelfId, bookHandling)`.
- **Ingestion**:
  - `scanIsbn(rawCode, options?: { allowDuplicate?: boolean }): Promise<ScanIsbnResult>` — normalizes ISBN → checks duplicates (unless `allowDuplicate`) → queries `BookCatalogPort.lookupByIsbn` → persists immediately into **Unorganized** (`target: undefined`) or returns `needs_manual_entry`.
  - `ingestCatalogBook(catalogBook, options?: { target?: { caseId: string; shelfId: string }; allowDuplicate?: boolean }): IngestResult`
  - `ingestManualBook(input: { title: string; authors: string[]; isbn?: string; publishedYear?: number | null }, options?: { target?: { caseId: string; shelfId: string }; allowDuplicate?: boolean }): IngestResult`
- **Placement**: `placeBookOnShelf(bookId, caseId, shelfId)`, `unassignBook(bookId)`, `removeBook(bookId)`.
- **Reading**: `setReadingStatus(bookId, status)`, `updateReadingProgress(bookId, progress)`, `updateBookPageCount(bookId, pageCount)`, `getBooksByReadingStatus(status)`, `getReadingStats()`, `filterBooks(filter)`.
- **Search**: `searchLocal(query, options?)`, `searchCatalog(query, signal?)`.
- **Portability**: `exportBackupJson(): string`, `importBackupJson(json: string): Library`.

---

## 7. Adapter Designs (`src/adapters/`)

### 7.1 `LocalStorageLibraryRepository` (`src/adapters/storage/LocalStorageLibraryRepository.ts`)
- **Primary Key**: `bookcase:library:v1:<ownerId>` (V0 default: `bookcase:library:v1:local-user`) — kept stable across app updates.
- **Backup Keys**:
  - `bookcase:library:last-good:<ownerId>`: rolling previous valid snapshot saved before each overwrite.
  - `bookcase:library:backup:v<N>:<ownerId>`: pre-migration snapshot preserved before any schema upgrade.
- **Envelope**:
  ```ts
  export interface PersistedLibraryEnvelope {
    readonly schemaVersion: 2;
    readonly library: Library;
  }
  ```
- **Migration & Never-Wipe Guarantee**:
  - `migrateLibrarySnapshot` (`src/domain/migrations.ts`) normalizes missing optional fields, runs step-by-step `vN -> vN+1` migrators, and validates all invariants via `validateLibrarySnapshot`.
  - On load error, `LocalStorageLibraryRepository.load` attempts recovery from `last-good`, and if unrecoverable or a newer future `schemaVersion` is found, throws `InvalidLibrarySnapshotError` **without deleting or overwriting** the primary key.
  - `src/main.tsx` catches boot-time `InvalidLibrarySnapshotError` and renders `StorageRecoveryScreen` (allowing raw JSON export, reload, or explicit typed-phrase `"reset local library"` reset), and calls `requestPersistentStorage()` (`navigator.storage.persist()`).
- **Save**: Serializes `PersistedLibraryV1` and catches `QuotaExceededError` cleanly with a descriptive error.

### 7.2 `OpenLibraryCatalogAdapter` (`src/adapters/catalog/OpenLibraryCatalogAdapter.ts`)
- **ISBN Lookup**: `GET https://openlibrary.org/api/books?bibkeys=ISBN:<isbn13>&format=json&jscmd=data`
  - Reads `data["ISBN:" + isbn13]`; extracts `title`, `authors[].name`, `cover.medium ?? cover.large ?? cover.small`, `publish_date` (parsed 4-digit year), `number_of_pages` (`pageCount`), and `identifiers.isbn_10[0]`.
  - Missing key → `{ status: 'not_found' }`.
- **Title Search**: `GET https://openlibrary.org/search.json?q=<encoded>&limit=12&fields=title,author_name,isbn,cover_i,first_publish_year,number_of_pages_median`
  - Normalizes `doc.isbn` list via `normalizeIsbn`, preferring the first valid `978`/`979` ISBN-13, and extracts `number_of_pages_median` as `pageCount`.
  - Cover URL: `doc.cover_i ? "https://covers.openlibrary.org/b/id/" + doc.cover_i + "-M.jpg" : null`.
- **Resilience**: Enforces an `8000ms` timeout combined with caller `AbortSignal`; network/abort/5xx errors return `{ status: 'offline_or_error', message }`.

### 7.3 `WasmBarcodeScannerAdapter` (`src/adapters/scanner/WasmBarcodeScannerAdapter.ts`)
- Uses `BarcodeDetector` from `barcode-detector/ponyfill` configured for `['ean_13', 'ean_8', 'upc_a']`. All decoding runs locally inside the browser's WASM worker/context—zero images leave the device.
- Checks `window.isSecureContext` and `navigator.mediaDevices?.getUserMedia`; if insecure context on LAN HTTP, emits `INSECURE_CONTEXT` error so UI explains HTTPS requirement and highlights Manual ISBN entry.
- Acquires camera: `navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })`.
- Configures `video.playsInline = true`, `video.muted = true`, `video.autoplay = true` (mandatory for iOS Safari inline playback).
- Runs a throttled scan loop (`~150ms` interval) using `pickFirstValidIsbn` to select the first valid normalized ISBN-13 in a frame, immediately invoking `callbacks.onBarcode(isbn13)` and stopping the scan loop (`ScanTab` stops the camera hardware immediately, freezes the captured frame, and overlays the detected ISBN).
- `session.stop()` cancels the loop, stops every `MediaStreamTrack`, and detaches `video.srcObject = null`.

### 7.4 `BrowserHapticsAdapter` (`src/adapters/system/BrowserHapticsAdapter.ts`) & `HapticsPort`
- Implements `HapticsPort` (`unlock()`, `triggerScanSuccess()`, `triggerScanWarning()`).
- Uses `navigator.vibrate` where supported, an iOS 17.4+ Safari `<input type="checkbox" switch />` Taptic pulse on user gesture (`unlock()`), and an unlocked Web Audio API confirmation chime on async scan detection (since iOS Safari blocks programmatic vibration outside direct user gestures).

### 7.5 Cover Image Resolution, Client-Side Optimization & Browser Caching (`src/adapters/cache/`)

#### Problem Context
- **Open Library Redirect Chain**: Requests to `https://covers.openlibrary.org/b/id/<id>-M.jpg` traverse two `302` redirects (`covers.openlibrary.org` → uncacheable `archive.org/download/...` → `ia*.us.archive.org/view_archive.php?...` with `Cache-Control: public, max-age=10800`), adding ~1.0–1.5 s latency on cache misses and failing offline.
- **Why Not `localStorage`**: `LocalStorageLibraryRepository` uses synchronous `localStorage` (~5 MB cap) with rolling `last-good` JSON snapshots; binary/base64 cover blobs must not bloat or risk quota errors on library persistence.
- **Single Source of Truth**: `vite.config.ts` registers `^https:\/\/covers\.openlibrary\.org\/.*` as `NetworkOnly` in Workbox so the Service Worker never caches raw, unoptimized remote images alongside our optimized Cache Storage bucket.

#### Resolution Flow (`BrowserCoverCacheAdapter` + `<BookCover />`)

```mermaid
flowchart TD
    START["BookCover(coverUrl)"] --> NULLCHK{"coverUrl === null?"}
    NULLCHK -- "Yes" --> EMPTY["Render BookOpen empty box"]
    NULLCHK -- "No" --> MEM{"getCachedUrl(url) in memoryUrls?"}
    MEM -- "Hit (0 ms)" --> IMG["Render img src='blob:...'"]
    MEM -- "Miss" --> PLACEHOLDER["Render framed placeholder box"]
    PLACEHOLDER --> INFLIGHT{"inFlight.has(url)?"}
    INFLIGHT -- "Yes" --> JOIN["Await existing Promise"]
    INFLIGHT -- "No" --> CACHE{"Cache Storage 'bookcase-covers-v1' match?"}
    CACHE -- "Hit (offline-capable)" --> REG["URL.createObjectURL(blob) -> memoryUrls"]
    CACHE -- "Miss" --> FETCH["fetch(url, { mode: 'cors', credentials: 'omit' })"]
    FETCH --> VALID{"response.ok & image/*?"}
    VALID -- "No" --> FAIL["Return null (keep placeholder, no raw-URL fallback)"]
    VALID -- "Yes" --> OPT["optimizeCoverImage(rawBlob)"]
    OPT --> OPTCHK{"Optimized blob != null & size > 0?"}
    OPTCHK -- "No (1x1 / corrupt)" --> FAIL
    OPTCHK -- "Yes" --> PUT["cache.put(url, 200 + X-Bookcase-Optimized: 1) & evict > 500"]
    PUT --> REG
    REG --> IMG
    JOIN --> IMG
```

#### Client-Side Optimization (`src/adapters/cache/optimizeCoverImage.ts`)
- **Decode**: Uses `createImageBitmap(rawBlob)` (releasing via `bitmap.close()` in `finally`), with an `HTMLImageElement` + temporary object URL fallback when `createImageBitmap` is unavailable.
- **Placeholder Rejection**: Rejects empty blobs and `<= 1×1` transparent placeholder images (returns `null`, preventing them from being cached).
- **Bounded Downscale**: `computeTargetDimensions(srcWidth, srcHeight, 240, 360)` preserves aspect ratio with `scale = Math.min(1, 240 / srcWidth, 360 / srcHeight)`—never upscaling, while providing `3×` iPhone Retina sharpness for the `80×112` `BookDetailSheet` slot.
- **Compact Encoding & iOS Safari Fallback**: Draws onto `OffscreenCanvas` (or `<canvas>`) with high-quality smoothing and encodes to `'image/webp'` at `COVER_ENCODE_QUALITY = 0.8`. Because iOS Safari silently falls back to uncompressed `'image/png'` when WebP canvas encoding is unsupported, the optimizer checks `blob.type === 'image/webp'` and re-encodes to `'image/jpeg'` (`0.8`) if not.
- **Size Guarantee**: Always returns the downscaled blob when `resized === true`; when `resized === false`, returns whichever of `encodedBlob` or `rawBlob` is smaller.

#### Storage, Eviction & Lifecycle Wiring (`src/adapters/cache/BrowserCoverCacheAdapter.ts`)
- **Cache Bucket**: `COVER_CACHE_NAME = 'bookcase-covers-v1'`, storing `200 OK` responses with `Content-Type`, `Content-Length`, `X-Bookcase-Optimized: 1`, and `X-Bookcase-Cached-At`.
- **LRU/FIFO Cap**: `DEFAULT_MAX_CACHED_COVERS = 500`; evicts oldest keys when `cache.keys().length > maxEntries`.
- **Graceful Degradation**: If `globalThis.caches` is unavailable (e.g., insecure non-HTTPS LAN dev context), `BrowserCoverCacheAdapter` degrades cleanly to in-memory `blob:` URL caching.
- **Background Prefetch**: `App.tsx` calls `coverCache.prefetchCovers(library.books.map((b) => b.coverUrl))` (bounded concurrency `DEFAULT_PREFETCH_CONCURRENCY = 3`) whenever `library.books` updates so scanned, searched, or imported books warm immediately.
- **Full Cleanup**: `SettingsSheet.tsx` invokes `coverCache.clear()` on "Delete Entire Library", revoking all in-memory `blob:` URLs and deleting `bookcase-covers-v1`.

### 7.6 System & In-Memory Adapters
- `SystemClockAdapter`: `new Date().toISOString()`.
- `CryptoIdGeneratorAdapter`: `crypto.randomUUID()` with safe RFC-4122 v4 fallback using `crypto.getRandomValues` if `randomUUID` is unavailable.
- `InMemoryAdapters.ts`: `InMemoryLibraryRepository`, `FakeBookCatalog`, `InMemoryCoverCacheAdapter`, `FixedClock`, `SequentialIdGenerator` for deterministic unit tests.

---

## 8. Composition Root & Thin iPhone-First UI (`src/composition/`, `src/ui/`)

### 8.1 `createAppContainer.ts` & `AppContext.tsx`
- Instantiates `LocalStorageLibraryRepository`, `OpenLibraryCatalogAdapter`, `BrowserCoverCacheAdapter`, `WasmBarcodeScannerAdapter`, `SystemClockAdapter`, `CryptoIdGeneratorAdapter`, and `LibraryService`.
- Provides `useLibraryService()`, `useCoverCache()`, `useBarcodeScanner()`, `useHaptics()`, and `useAppMetadata()` hooks; `useLibrary()` subscribes to `LibraryService.subscribe`.

### 8.2 Layout & Tabs (`src/ui/App.tsx`)
- Full-height mobile shell (`h-dvh flex flex-col bg-slate-50 text-slate-900`) respecting `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)`.
- Top bar: Library title + Settings gear icon (`SettingsSheet`).
- 3-tab bottom navigation (`min-h-[44px]` touch targets):
  1. **Library** (`LibraryTab.tsx`): Built-in **Unorganized** default bookcase at the top (hidden when 0 unorganized books, styled as a regular non-deletable bookcase card when populated, renamable via `renameDefaultCase`, with an explanatory info callout inside its detail view and a single **"Organize"** header button for 1-tap or multi-select shelf placement) + custom Cases with shelf/book counts → drill into Case to view/add/rename/delete Shelves → expand Shelf to view books sorted ascending by `position`.
  2. **Scan** (`ScanTab.tsx`): Full-bleed rear-camera viewfinder with overlaid **Start Scanning** / **Stop Scanning** / **Scan Another** control + immediate stop & frozen frame with detected `ISBN` overlay + sensory confirmation + instant capture into Unorganized + non-blocking toast with **"Place on Shelf"** button + always-visible **Manual ISBN** input.
  3. **Search** (`SearchTab.tsx`): Sticky search input → **In Your Library** (instant, location pill) + **Add to Library** (debounced Open Library results, tap to open Quick Ingest sheet) + **"Can't find it? Add manually"**.

### 8.3 Reusable UI Components & Bottom Sheets (`src/ui/components/`)
- `BookCover.tsx`: Shared cover renderer (`sm` `36×48`, `md` `56×80`, `lg` `80×112`) used across `LibraryTab`, `SearchTab`, and `BookDetailSheet`. Renders `<BookOpen />` when `coverUrl` is `null`, a framed placeholder box while resolving or if unresolved, and `<img src={resolvedUrl} loading="lazy" decoding="async" />` strictly from `CoverCachePort` (no fallback to raw remote URLs).
- `ShelfPickerSheet.tsx`: Pick Case → Shelf; includes inline **"Create Case / Shelf"** form when the library is empty or user wants a new destination on the fly.
- `BookDetailSheet.tsx`: Cover, title, authors, ISBN, current location (`Case › Shelf · #pos` or `Unorganized`), **Place / Move**, **Move to Unorganized**, **Remove Copy**.
- `DuplicateBookSheet.tsx`: Lists existing copy location(s), **"View / Move Existing"**, and **"Add Another Copy"**.
- `ManualBookSheet.tsx`: Title, Author(s), optional ISBN, optional Published Year, with **"Save Unorganized"** and **"Place on Shelf"** actions.
- `DeleteConfirmSheet.tsx`: Radio choice between **Move books to Unorganized** (default) and **Delete all books inside**, disabling the destructive confirm button until the user types `"delete books in case"` (or `"delete books in shelf"`).
- `SettingsSheet.tsx`: Edit Library name, **Export JSON Backup**, **Import JSON Backup** (file input with validation feedback).

---

## 9. PWA, Local HTTPS & Cloudflare Workers Static Assets

- **`vite.config.ts`**:
  - `VitePWA({ registerType: 'autoUpdate', manifest: { name: 'Bookcase', short_name: 'Bookcase', display: 'standalone', orientation: 'portrait', theme_color: '#ffffff', background_color: '#f8fafc', icons: [...] }, workbox: { runtimeCaching: [{ urlPattern: /^https:\/\/openlibrary\.org\/.*/i, handler: 'NetworkOnly' }, { urlPattern: /^https:\/\/covers\.openlibrary\.org\/.*/i, handler: 'NetworkOnly' }] } })`
  - Optional `basicSsl()` from `@vitejs/plugin-basic-ssl` when `process.env.VITE_HTTPS === '1'`.
- **`cloudflare.config.ts`** (Cloudflare Workers Static Assets via `cf` 1.0):
  - `worker.name: "bookcase"`, `worker.compatibilityDate: "2026-12-27"`, `worker.domains: ["bookcase.jacobmiller22.com"]`, `worker.assets: { notFoundHandling: "single-page-application" }`.
- **Scripts**:
  - `pnpm run dev` → `vite --host` (for Mac `http://localhost:5173`)
  - `pnpm run dev:https` → `VITE_HTTPS=1 vite --host` (for iPhone Safari LAN testing with camera + Service Worker)
  - `pnpm run cf:dev` → `pnpm run build && cf dev`
  - `pnpm run cf:dry-run` → `pnpm run build && cf deploy ./dist --dry-run`
  - `pnpm run cf:deploy` → `pnpm run build && cf deploy ./dist`
  - `pnpm run cf:preview` → `pnpm run build && cf previews deploy ./dist`

---

## 10. Verification & Testing Strategy

1. **Unit & Adapter Tests (`pnpm run test`)**:
   - `isbn.test.ts`: ISBN-13 checksums, ISBN-10 → ISBN-13 conversion, formatting stripping, invalid rejection.
   - `libraryOperations.test.ts`: Case/Shelf CRUD, gap-tolerant non-shifting `position`, safe vs cascade delete, duplicate detection, local search, snapshot validation.
   - `LibraryService.test.ts`: Scan instant-capture, duplicate warning + second copy, offline/not-found manual fallback, search quick-ingest (Unorganized & Shelf), export/import round-trip.
   - `LocalStorageLibraryRepository.test.ts` & `OpenLibraryCatalogAdapter.test.ts`: Storage round-trip, corrupt JSON rejection, Open Library mapping & timeout/offline handling.
   - `optimizeCoverImage.test.ts`, `BrowserCoverCacheAdapter.test.ts` & `BookCover.test.tsx`: Aspect-preserving downscale, `1×1` rejection, Safari WebP-to-JPEG fallback, Cache Storage hit/miss/eviction, deduplication, and `<BookCover />` non-fallback rendering.
2. **Type & Boundary Checks (`pnpm run typecheck && pnpm run lint`)**:
   - Zero TypeScript errors; zero ESLint hexagonal boundary violations.
3. **Production PWA Build (`pnpm run build`)**:
   - Clean `dist/` build with `manifest.webmanifest` and `sw.js`.
4. **iPhone Viewport E2E (`pnpm run test:e2e`)**:
   - Playwright at `390×844` against `vite preview` with mocked Open Library routes covering Case/Shelf creation, manual ISBN instant capture + toast organize, duplicate warning + second copy, unified search + quick-ingest, reload persistence, safe vs typed-confirmation cascade delete, and client-side cover downscaling (`<= 240×360`) + `bookcase-covers-v1` Cache Storage offline rendering.
5. **Manual iPhone Check**:
   - Test `pnpm run dev:https` on iPhone Safari, Add to Home Screen, live rear-camera barcode scan, search, and JSON export.

---

## 11. Key Pitfalls & V1 Deferrals

- **iOS Safari `<video>`**: Must set `playsInline`, `muted`, and `autoPlay` to prevent fullscreen takeover or black viewfinder.
- **Scanner Frame Flood**: Per-ISBN `2500ms` cooldown + `150ms` cadence prevents duplicate captures.
- **Open Library Dirty Data**: Search results can contain mixed/invalid ISBNs; normalize and pick the first valid ISBN-13.
- **iOS Safari Canvas WebP Encoding**: Safari does not support WebP encoding in `canvas.toBlob` / `OffscreenCanvas.convertToBlob` and silently returns `image/png`. `optimizeCoverImage` checks `blob.type === 'image/webp'` and falls back to `image/jpeg` (`0.8`).
- **Deferred to V1 / Online Mode**: User authentication (Apple/Google OAuth), Cloudflare D1/KV cloud library sync, social follows/privacy, and Strava-style reading activity posts are specified in [Online Mode Architecture & Design](./ONLINE_MODE_DESIGN.md); drag-and-drop shelf position shifting and cover-wall UI polish remain deferred.
