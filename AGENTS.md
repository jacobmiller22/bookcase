# Bookcase Agent & Developer Guide

Bookcase is an iPhone-first Progressive Web App (PWA) for cataloging physical books into a virtual mirror of physical storage (**Library → Case → Shelf → Book**), built with React, TypeScript, Tailwind CSS v4, and Vite, and deployed to Cloudflare Workers Static Assets (`bookcase.jacobmiller22.com`).

---

## Mandatory Versioning, Preview-First & Main Promotion Policy

**Every commit MUST increment `"version"` in `package.json` by at least a `patch` bump (`MAJOR.MINOR.PATCH`), following Semantic Versioning conventions.** No commit (not even small tweaks, refactors, maintenance, or docs updates) should leave `"version"` unchanged.

### Preview-First Default (Every Change)

**Every change (and every follow-up iteration on a branch) MUST proactively create a new versioned Cloudflare Worker Preview (`*.workers.dev`) without waiting for the user to ask.** Do not stop at uncommitted edits or a local-only branch once work is verified. Unless the user explicitly asks to pause, keep changes local, or merge/promote directly to production, proactively:

1. Work in a dedicated Worktrunk (`wt`) worktree branch (never directly on `main`).
2. Bump `"version"` in `package.json` according to SemVer (at minimum `patch`).
3. Run verification (`pnpm run check`, plus `pnpm run test:e2e` for UI or behavioral changes).
4. Commit all changes (including the bumped `package.json`) so `__APP_BUILD_ID__` and `__APP_VERSION__` stay in lockstep.
5. Deploy a Cloudflare Worker Preview (`pnpm run cf:preview`, which runs `pnpm run build && cf previews deploy ./dist`, derives the preview name from the current Git branch, and publishes a `*.workers.dev` preview URL).
6. Always share the resulting `*.workers.dev` preview URL (along with the new version and branch/worktree name) in the response so the user can test immediately.

Do **not** auto-merge into `main` or deploy to production (`bookcase.jacobmiller22.com`) unless the user explicitly asks to merge, promote, or ship straight to production. Keep the worktree alive on its branch for review and follow-up iterations.

### Merging Means Main Promotion

Whenever the user asks to **merge** (or promote) a branch/worktree, treat that as a full promotion to `main` and production (`https://bookcase.jacobmiller22.com`):

1. Ensure the branch has a committed, freshly bumped `"version"` in `package.json` and passes verification (`pnpm run check`, plus `pnpm run test:e2e` for UI or behavioral changes).
2. Merge the worktree into `main` and clean up the worktree (`wt merge`).
3. Push `main` to `origin` (`git push origin main`).
4. Deploy `main` to production (`pnpm run cf:deploy` → `https://bookcase.jacobmiller22.com`).

**Every deploy MUST build from a freshly bumped and committed `"version"` in `package.json`.**

- Applies to all deployments: `pnpm run cf:preview`, `pnpm run cf:deploy`, or any direct `cf previews deploy` / `cf deploy` invocation.
- **Never** deploy without first bumping and committing `"version"` in `package.json`.

### Semver Bump Conventions

- `patch` (e.g., `0.3.0` → `0.3.1`): **minimum for all commits** — bug fixes, UI/styling tweaks, copy updates, docs, refactors, maintenance.
- `minor` (e.g., `0.3.0` → `0.4.0`): backwards-compatible features, user-facing enhancements, or new capabilities.
- `major` (e.g., `0.x.y` → `1.0.0`): breaking changes or major milestone releases.

### How Versioning Works

`vite.config.ts` (`readAppBuildInfo()`) reads `package.json`'s `"version"` into `__APP_VERSION__`, `git rev-parse --short HEAD` into `__APP_BUILD_ID__`, and the build timestamp into `__APP_RELEASED_AT__`. `LocalStorageAppMetadataAdapter` persists and compares these values under `bookcase:app-meta:v1` to track `previousVersion` and `updatedAt` displayed in Settings.

### Change Delivery Checklist (Default — Preview)

1. Bump `"version"` in `package.json` (`pnpm version patch --no-git-tag-version`, `minor`, `major`, or edit `package.json` directly).
2. Run `pnpm run check` (and `pnpm run test:e2e` for UI or behavioral changes).
3. Commit the changes including the bumped `package.json` so `__APP_BUILD_ID__` and `__APP_VERSION__` stay in lockstep.
4. Deploy a Worker Preview (`pnpm run cf:preview`) and share the resulting `*.workers.dev` URL, version, and branch name.

### Merge / Main Promotion Checklist (Promote to `main` & Production)

1. Verify the branch has a clean, committed, freshly bumped `"version"` in `package.json` and passes `pnpm run check` (plus `pnpm run test:e2e` if applicable).
2. Merge into `main` and clean up the worktree (`wt merge`).
3. Push `main` (`git push origin main`).
4. Deploy `main` to production (`pnpm run cf:deploy` → `https://bookcase.jacobmiller22.com`).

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
4. When finished and verified, proactively commit (with a bumped `package.json` version), deploy a Worker Preview from the worktree branch (`pnpm run cf:preview`), share the resulting `*.workers.dev` preview link with the user, and keep the worktree active for review or further iterations.
5. When the user asks to merge (promote to `main`), integrate and clean up with `wt merge`, push `main` (`git push origin main`), and promote to production with `pnpm run cf:deploy` (or remove a discarded worktree via `wt remove <branch-name>`).

---

## Toolchain & Commands

Always use `pnpm` within this repository:

- `pnpm run dev` — Start Vite dev server on all network interfaces
- `pnpm run dev:https` — Start Vite dev server with local self-signed HTTPS (`VITE_HTTPS=1`)
- `pnpm run check` — Run `typecheck`, `lint`, `test`, and `build`
- `pnpm run test:e2e` — Run Playwright iPhone (`390×844`) end-to-end suite
- `pnpm run cf:dry-run` — Build and validate Cloudflare deployment package locally
- `pnpm run cf:preview` — Build and deploy a branch Worker Preview (`*.workers.dev` URL; default for every change)
- `pnpm run cf:deploy` — Build and promote `main` to production (`bookcase.jacobmiller22.com`; run on merge)

---

## Architecture

Bookcase follows **Hexagonal Architecture (Ports & Adapters)** with layer import boundaries enforced by `eslint.config.js`:

- `src/domain/` — Pure TypeScript entities, ISBN logic, operations, and schema migrations (no external or UI/I/O dependencies)
- `src/ports/` — Outbound interfaces (`LibraryRepository`, `BookCatalog`, `BarcodeScanner`, `Haptics`, `Clock`, `Id`, `AppMetadataPort`)
- `src/application/` — Framework-agnostic `LibraryService` use cases
- `src/adapters/` — `LocalStorage`, `OpenLibrary`, WASM `BarcodeDetector`, `BrowserHaptics`, `LocalStorageAppMetadataAdapter`, and `InMemory` test doubles
- `src/composition/` — DI container (`createAppContainer`) and React Context (`AppContext`)
- `src/ui/` — Thin iPhone-first React + Tailwind v4 PWA components

---

## Typography Design Standard

All UI typography in `src/ui/` must use the 10 theme-aware semantic `.type-*` classes (`type-heading`, `type-title`, `type-item`, `type-body`, `type-control`, `type-control-sm`, `type-overline`, `type-caption`, `type-badge`, `type-mono`) defined in `src/index.css` and documented in [`docs/TYPOGRAPHY.md`](./docs/TYPOGRAPHY.md). Never use raw Tailwind font-size/family utilities (`text-xs`, `text-sm`, `text-[...]`, `font-mono`, `font-serif`) or inline `fontFamily`/`fontSize` styles in UI components (enforced by `src/ui/themes/__tests__/typographyStandard.test.ts`; miniature 3D book geometry in `Book3D.tsx` and `BookCoverPoster.tsx` is exempt).
