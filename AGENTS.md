# Bookcase Agent & Developer Guide

Bookcase is an iPhone-first Progressive Web App (PWA) for cataloging physical books into a virtual mirror of physical storage (**Library → Case → Shelf → Book**), built with React, TypeScript, Tailwind CSS v4, and Vite, and deployed to Cloudflare Workers Static Assets (`bookcase.jacobmiller22.com`).

---

## Mandatory Deployment & Versioning Rule

**Every deploy MUST increment `"version"` in `package.json` before building and deploying.**

- Applies to all deployments: `pnpm run cf:deploy`, `pnpm run cf:preview`, or any direct `cf deploy` / `cf previews deploy` invocation.
- **Never** deploy without first bumping `"version"` in `package.json`.

### Semver Bump Conventions

- `patch` (e.g., `0.1.0` → `0.1.1`): bug fixes, UI/styling tweaks, copy updates, maintenance.
- `minor` (e.g., `0.1.0` → `0.2.0`): backwards-compatible features or enhancements.
- `major` (e.g., `0.x.y` → `1.0.0`): breaking changes or major releases.

### How Versioning Works

`vite.config.ts` (`readAppBuildInfo()`) reads `package.json`'s `"version"` into `__APP_VERSION__`, `git rev-parse --short HEAD` into `__APP_BUILD_ID__`, and the build timestamp into `__APP_RELEASED_AT__`. `LocalStorageAppMetadataAdapter` persists and compares these values under `bookcase:app-meta:v1` to track `previousVersion` and `updatedAt` displayed in Settings.

### Required Deploy Checklist

1. Bump `"version"` in `package.json` (e.g., `pnpm version patch --no-git-tag-version`, `minor`, `major`, or edit `package.json` directly).
2. Run `pnpm run check` (and `pnpm run test:e2e` for UI or behavioral changes).
3. Commit the changes including the bumped `package.json` so `__APP_BUILD_ID__` reflects the exact deployed commit.
4. Deploy with `pnpm run cf:deploy` (production) or `pnpm run cf:preview` (preview).

---

## Mandatory Git Worktree Protocol (Worktrunk / `wt`)

**For any new feature, intent, bugfix, or instruction, ALWAYS create a dedicated Git worktree using Worktrunk (`wt`) before starting planning or implementation.**

- Never plan against or make edits directly in the primary working tree or on `main`.

### Workflow & Commands

1. Inspect existing worktrees: `wt list`
2. Create and switch to a dedicated worktree before planning or coding:
   ```bash
   wt switch --create <branch-name>
   ```
   (e.g., `feat/<slug>`, `fix/<slug>`, `chore/<slug>`).
3. Confine all planning investigation, file edits, builds, tests, and commits strictly to the dedicated worktree.
4. When finished and verified, integrate and clean up with `wt merge` (or remove manually via `wt remove <branch-name>`).

---

## Toolchain & Commands

Always use `pnpm` within this repository:

- `pnpm run dev` — Start Vite dev server on all network interfaces
- `pnpm run dev:https` — Start Vite dev server with local self-signed HTTPS (`VITE_HTTPS=1`)
- `pnpm run check` — Run `typecheck`, `lint`, `test`, and `build`
- `pnpm run test:e2e` — Run Playwright iPhone (`390×844`) end-to-end suite
- `pnpm run cf:dry-run` — Build and validate Cloudflare deployment package locally
- `pnpm run cf:preview` — Build and deploy a preview URL
- `pnpm run cf:deploy` — Build and deploy to production (`bookcase.jacobmiller22.com`)

---

## Architecture

Bookcase follows **Hexagonal Architecture (Ports & Adapters)** with layer import boundaries enforced by `eslint.config.js`:

- `src/domain/` — Pure TypeScript entities, ISBN logic, operations, and schema migrations (no external or UI/I/O dependencies)
- `src/ports/` — Outbound interfaces (`LibraryRepository`, `BookCatalog`, `BarcodeScanner`, `Haptics`, `Clock`, `Id`, `AppMetadataPort`)
- `src/application/` — Framework-agnostic `LibraryService` use cases
- `src/adapters/` — `LocalStorage`, `OpenLibrary`, WASM `BarcodeDetector`, `BrowserHaptics`, `LocalStorageAppMetadataAdapter`, and `InMemory` test doubles
- `src/composition/` — DI container (`createAppContainer`) and React Context (`AppContext`)
- `src/ui/` — Thin iPhone-first React + Tailwind v4 PWA components
