# Bookcase V0 — Product Requirements Document (PRD)

**Version:** V0  
**Target Platform:** iPhone-first Progressive Web App (PWA)  
**Persistence (V0):** Browser `localStorage` with JSON Export / Import  
**Architecture:** Isolated Hexagonal Domain Core (Ports & Adapters)

---

## 1. Overview & V0 Objective

**Bookcase V0** is a fast, mobile-ergonomic PWA that lets you catalog physical books into a virtual mirror of your physical storage: **`Library → Case → Shelf → Book`**.

The V0 goal is functional clarity and architectural cleanliness:
1. Capture physical books effortlessly on an iPhone by scanning their ISBN barcode (100% on-device) or searching by title.
2. Mirror where each physical copy actually lives across your Cases and Shelves—or keep newly acquired books in an **Unorganized** queue until you place them.
3. Keep the UI deliberately simple and utilitarian for V0 while isolating all business logic in a pure, framework-agnostic domain core ready for V1 visual polish, shelf-order shifting, and cloud sync.

---

## 2. Functional Requirements

### FR-1: Virtual Organization (`Library → Case → Shelf → Book`)
- **Dedicated Library**: Every user owns a dedicated `Library` (`id`, `ownerId`, `name`). V0 boots directly into a single implicit local library stored in `localStorage`, while preserving `ownerId` and `schemaVersion` in the domain model so V1 authentication and multi-user cloud sync require only swapping the persistence adapter.
- **Cases**: Named sections representing physical bookcases or storage areas (e.g., *"Living Room Tall Case"*, *"Bedroom Nightstand"*). Users can create, rename, and delete Cases.
- **Shelves**: Ordered shelves within a Case (e.g., *Shelf 1 (Top)*, *Shelf 2*). Users can add, rename, and delete Shelves.
- **Physical Copy Tracking**:
  - Each `LibraryBook` represents an individual physical copy (`id`, `isbn13`, `isbn10`, `title`, `authors`, `coverUrl`, `publishedYear`, `addedAt`, `placement`).
  - `placement` is either `null` (**Unorganized**) or `{ caseId, shelfId, position }`.
- **V1-Ready Shelf Position (No Shifting in V0)**:
  - Placing a book onto a shelf assigns a gap-tolerant numeric `position` (`maxPositionOnShelf + 1`, starting at `1`).
  - Removing or moving a book off a shelf leaves sibling books' `position` values untouched—there is no re-indexing or drag-and-drop shifting UI in V0, while sorting ascending by `position` preserves physical left-to-right order for V1.

### FR-2: Case & Shelf Deletion Policy
- **Default (Safe Unassign)**: Deleting a Case or Shelf defaults to `bookHandling: 'unassign'`, which safely moves all contained books back to **Unorganized** (`placement: null`). Books are never silently lost.
- **Opt-In Cascade Delete**: Users may explicitly choose `bookHandling: 'delete'` to delete a Case or Shelf **along with all books inside it**.
  - This destructive option is strictly gated in the UI: the confirm button remains disabled until the user types the exact phrase `"delete books in case"` (when deleting a Case) or `"delete books in shelf"` (when deleting a Shelf).

### FR-3: Barcode Scanning & Instant Capture
- **100% On-Device Decoding**: The live rear-camera viewfinder decodes `EAN-13`, `EAN-8`, and `UPC-A` barcodes locally on the iPhone using a local WASM detector. **Zero video frames or images ever leave the device**; only the decoded ISBN string is sent to Open Library.
- **ISBN Normalization**: Scanned codes and manual ISBNs are validated and normalized to 13-digit ISBN-13 (converting valid ISBN-10 inputs to ISBN-13).
- **Metadata Lookup**: Queries the **Open Library API** (no API key required) for title, authors, cover image URL, and publication year.
- **Instant Capture into Unorganized**:
  - Non-duplicate scans with a valid Open Library match are immediately saved into **Unorganized** (zero extra taps when scanning a stack of books).
  - As soon as a valid ISBN is detected, the camera turns off immediately, freezes the captured frame with the detected `ISBN` overlaid on top, and triggers sensory confirmation (Android `navigator.vibrate`, iOS tap-time Taptic pulse, and unlocked Web Audio confirmation chime).
  - The **Start Scanning** / **Stop Scanning** / **Scan Another** control is overlaid directly on the full-bleed camera viewfinder.
  - A non-blocking confirmation toast displays the captured title with a quick **"Place on Shelf"** shortcut if the user wants to organize it immediately.
- **Manual Fallbacks**:
  - A **Manual ISBN Entry** input is always accessible below the viewfinder for worn barcodes or desktop use.
  - If Open Library returns not-found or the device is offline, V0 opens a **Manual Book Entry** sheet pre-filled with the scanned ISBN, offering **"Save Unorganized"** and **"Place on Shelf"**.

### FR-4: Duplicate Detection & Multi-Copy Support
- Before ingesting a book (via scan, search quick-ingest, or manual entry), the domain checks for existing copies in the library—matching normalized ISBN-13 first, with a case-insensitive title + first-author fallback.
- When a match is found, V0 pauses to warn the user and displays the existing copy's current location(s) (`Case › Shelf` or `Unorganized`), offering two actions:
  1. **View / Move Existing** — inspect or relocate the owned copy.
  2. **Add Another Copy** — explicitly ingest a second physical copy.

### FR-5: Unified Search & Quick-Ingest
A single search bar queries both your personal inventory and the external catalog in two clearly separated sections:
1. **In Your Library** *(instant, 100% offline)*:
   - Matches against title, authors, ISBN-13, and ISBN-10.
   - Displays each owned copy with a location badge (`Case › Shelf` or `Unorganized`).
   - Tapping an owned result opens its detail sheet to view, move to another shelf, unassign, or remove.
2. **Add to Library** *(debounced Open Library search)*:
   - Displays external catalog matches, flagged if already owned in your library.
   - Tapping **"Add"** opens a Quick Ingest bottom sheet with explicit **"Save Unorganized"** and **"Place on Shelf"** (Case → Shelf picker) buttons.
- Includes a **"Can't find it? Add manually"** action at the bottom of search results.

### FR-6: Default Unorganized Bookcase & Data Portability
- **Unorganized Default Bookcase**: A special built-in bookcase (default name `Unorganized`, `placement === null`, newest first) that cannot be deleted, can be renamed, and is hidden from the **Bookcases** list when it has 0 unorganized books. When populated, it renders as a regular bookcase card with a live count badge; opening it displays an informational note explaining why it behaves differently from custom bookcases (single flat list without shelves, non-deletable, renamable) and a single **"Organize"** button in the header (opening the shelf picker directly for 1 book, or multi-select mode to batch-place selected books). If the library has no custom Cases/Shelves yet, the picker supports inline quick-creation of a Case and Shelf.
- **JSON Export / Import (Settings)**:
  - **Export**: Downloads a versioned `.json` backup of the entire library (`schemaVersion: 1`) to protect against iOS Safari `localStorage` eviction.
  - **Import**: Loads a `.json` backup file, validates all domain invariants before applying, and replaces the local library cleanly (or surfaces a clear validation error without corrupting existing data).

---

## 3. Non-Functional Requirements

- **iPhone-First Mobile Ergonomics**:
  - Designed for `390×844` portrait viewports using `100dvh` and `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)`.
  - Standalone PWA metadata (`apple-mobile-web-app-capable`, `viewport-fit=cover`, manifest icons) for Add to Home Screen.
  - Minimum `44×44px` tap targets on interactive controls.
  - 3-tab thumb-reachable bottom navigation: **Library** (including the built-in **Unorganized** default bookcase when populated), **Scan**, **Search**, plus a top-right **Settings** button.
- **Privacy**: All camera frames and barcode decoding stay strictly on-device. No analytics, tracking, or image uploads.
- **HTTPS Secure Context Requirement**: iOS Safari requires HTTPS for `getUserMedia` (camera) and Service Workers on LAN or remote origins (`http://localhost` is exempt on desktop). Local iPhone testing uses HTTPS dev serving (`dev:https`), and production hosting uses standard HTTPS.
- **Offline & Update Persistence**: Browsing Cases/Shelves, organizing books, searching **In Your Library**, manual book entry, and JSON export/import all work 100% offline. App deployments and schema updates never wipe `localStorage`—all updates preserve the primary storage key, maintain a rolling last-good backup, run forward schema migrations, and surface a non-destructive recovery screen if stored data cannot be read. (Note: on iOS, Safari browser tabs and Add-to-Home-Screen PWAs maintain separate `localStorage` containers; use JSON Export/Import in Settings if moving between them.)

---

## 4. Key User Flows & Acceptance Criteria

| Flow | Expected Behavior & Acceptance Criteria |
| :--- | :--- |
| **Scan → Instant Capture** | Scanning a valid unowned ISBN fetches Open Library metadata, saves the book to **Unorganized**, and shows a toast with a **"Place on Shelf"** button. |
| **Scan → Duplicate** | Scanning an already-owned ISBN pauses ingestion, displays existing copy location(s), and lets the user **View / Move** or **Add Another Copy**. |
| **Scan → Offline / Not Found** | If Open Library fails or returns no match, a **Manual Book Entry** sheet opens pre-filled with the ISBN and offers **Save Unorganized** or **Place on Shelf**. |
| **Unified Search → Locate Owned** | Typing a title/author/ISBN immediately shows **In Your Library** matches with exact `Case › Shelf` or `Unorganized` badges even while offline. |
| **Unified Search → Quick Ingest** | Tapping an unowned **Add to Library** result lets the user choose **Save Unorganized** or **Place on Shelf** (picking Case → Shelf). |
| **Organize Unorganized Book** | Tapping **Place on Shelf** on an unorganized book places it on the chosen shelf with `position = max + 1`; remaining books on any source shelf do not shift positions. |
| **Safe vs Cascade Delete** | Deleting a Case defaults to moving its books to **Unorganized**. Selecting cascade delete requires typing `"delete books in case"` before confirming. |
| **JSON Export / Import** | Exporting produces a valid `schemaVersion: 1` JSON file; importing restores Cases, Shelves, and Books; malformed JSON is rejected without data loss. |

---

## 5. Decisions Intentionally Deferred (V1 / Out of Scope)

- User authentication, accounts, and multi-device cloud database sync.
- Drag-and-drop shelf reordering and shifting sibling book positions left-to-right.
- Rich visual bookshelf rendering, cover-wall animations, and custom themes.
- Reading progress, ratings, personal notes, tags, or lending/borrowing tracking.
