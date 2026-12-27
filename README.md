# Bookcase

An iPhone-first Progressive Web App (PWA) for cataloging physical books into a virtual mirror of your physical storage (**Library → Case → Shelf → Book**).

- **Live App:** https://bookcase.jacobmiller22.com
- **Design Docs:** [docs/PRD.md](docs/PRD.md) · [docs/LOW_LEVEL_DESIGN.md](docs/LOW_LEVEL_DESIGN.md)

---

## V0 Features

- **Virtual Physical Organization (`Library → Case → Shelf → Book`)**
  - Create, rename, and delete **Cases** and ordered **Shelves** inside your Library.
  - Track each physical copy's shelf placement with a gap-tolerant `#position` (preserved without shifting siblings in V0, ready for V1 visual shelf ordering).
  - Built-in **Unorganized** default bookshelf at the top of the Library tab with a single **Organize** button (1-tap placement for 1 book, multi-select batch placement for multiple books).
- **100% On-Device Barcode Scanning**
  - Live rear-camera viewfinder using `barcode-detector` (ZXing-C++ WASM) — **no video frames or images leave your device**.
  - Stops the camera immediately upon detecting a valid ISBN, freezes the captured frame with the detected ISBN overlaid, and saves the book to **Unorganized** via Open Library metadata (with manual ISBN and offline/manual book entry fallbacks).
  - Warns on duplicate copies, showing existing location(s) with **View / Move Existing** or **Add Another Copy**.
- **Unified Search & Quick-Ingest**
  - Instant offline **In Your Library** results (with `Case › Shelf` or `Unorganized` badges) paired with debounced **Add to Library** Open Library results offering **Save Unorganized** or **Place on Shelf**.
- **Safe Deletion & Update-Safe Persistence**
  - Deleting a Case or Shelf defaults to moving contained books to **Unorganized**; cascade deletion is gated behind typing `"delete books in case"` or `"delete books in shelf"`.
  - Stored in browser `localStorage` (`bookcase:library:v1:local-user`) with forward schema migrations (`src/domain/migrations.ts`), rolling `last-good` backups, a non-destructive recovery screen (`StorageRecoveryScreen`), and JSON Export / Import in Settings.

---

## Architecture

Bookcase uses **Hexagonal Architecture (Ports & Adapters)** with import boundaries enforced by ESLint (`eslint.config.js`):

```text
src/
├── domain/        # Pure TypeScript entities, ISBN logic, operations, schema migrations (0 external deps)
├── ports/         # Outbound interfaces (LibraryRepository, BookCatalog, BarcodeScanner, Haptics, Clock, Id)
├── application/   # Framework-agnostic LibraryService use cases
├── adapters/      # LocalStorage, OpenLibrary, WASM BarcodeDetector, BrowserHaptics, InMemory test doubles
├── composition/   # DI container (createAppContainer) & React Context (AppContext)
└── ui/            # Thin iPhone-first React + Tailwind v4 PWA (Library with integrated search, Scan + bottom sheets)
```

---

## Getting Started

**Requirements:** Node.js `22+` and `pnpm`

```bash
pnpm install
```

### Local Development

```bash
# Mac / localhost (http://localhost:5173)
pnpm run dev

# iPhone Safari LAN testing over HTTPS (required by iOS for camera & Service Workers)
pnpm run dev:https
```

### Scripts

| Command | Description |
| :--- | :--- |
| `pnpm run dev` | Start Vite dev server on all network interfaces |
| `pnpm run dev:https` | Start Vite dev server with local self-signed HTTPS (`VITE_HTTPS=1`) |
| `pnpm run typecheck` | Run TypeScript typecheck (`tsc --noEmit`) |
| `pnpm run lint` | Run ESLint (including hexagonal layer boundary rules) |
| `pnpm run test` | Run Vitest unit & adapter test suites |
| `pnpm run test:e2e` | Run Playwright iPhone (`390×844`) end-to-end suite |
| `pnpm run build` | Build production PWA bundle into `dist/` |
| `pnpm run check` | Run `typecheck`, `lint`, `test`, and `build` |

---

## Cloudflare Deployment (`cf` 1.0)

Configured via [`cloudflare.config.ts`](cloudflare.config.ts) using Cloudflare Workers Static Assets (`notFoundHandling: "single-page-application"`) on custom domain `bookcase.jacobmiller22.com`.

```bash
pnpm exec cf auth login   # Authenticate once with your Cloudflare account
pnpm run cf:dry-run       # Build & validate deployment package locally
pnpm run cf:preview       # Deploy a preview URL
pnpm run cf:deploy        # Build & deploy to production (bookcase.jacobmiller22.com)
```
