# Bookcase Agent & Developer Guide

Bookcase is an iPhone-first Progressive Web App (PWA) for cataloging physical books into a virtual mirror of physical storage (**Library → Case → Shelf → Book**), built with React, TypeScript, Tailwind CSS v4, and Vite, and deployed to Cloudflare Workers Static Assets (`bookcase.jacobmiller22.com`).

---

## Mandatory Versioning & Proactive Ship Policy

**Every commit MUST increment `"version"` in `package.json` by at least a `patch` bump (`MAJOR.MINOR.PATCH`), following Semantic Versioning conventions.** No commit (not even small tweaks, refactors, maintenance, or docs updates) should leave `"version"` unchanged.

**Be proactive about shipping end-to-end (commit → merge → push → deploy).** Do not stop at uncommitted edits, a local-only branch, or an undeployed app release once work is verified. Unless the user explicitly asks to pause, keep changes local, or deploy a preview only, proactively:

1. Bump `"version"` in `package.json` according to SemVer (at minimum `patch`).
2. Run verification (`pnpm run check`, plus `pnpm run test:e2e` for UI or behavioral changes).
3. Commit all changes (including the bumped `package.json`) with a clear commit message.
4. Merge the worktree into `main` (`wt merge`) and push to `origin` (`git push origin main`).
5. Deploy the new app version to production (`pnpm run cf:deploy`) whenever user-facing or runtime/app changes (source code, UI, assets, build config, or dependencies) are shipped. (Strictly docs-only commits still require a `patch` bump, commit, merge, and push, and may skip redeploying production unless requested.)

**Every deploy MUST build from a freshly bumped and committed `"version"` in `package.json`.**

- Applies to all deployments: `pnpm run cf:deploy`, `pnpm run cf:preview`, or any direct `cf deploy` / `cf previews deploy` invocation.
- **Never** deploy without first bumping and committing `"version"` in `package.json`.

### Semver Bump Conventions

- `patch` (e.g., `0.3.0` → `0.3.1`): **minimum for all commits** — bug fixes, UI/styling tweaks, copy updates, docs, refactors, maintenance.
- `minor` (e.g., `0.3.0` → `0.4.0`): backwards-compatible features, user-facing enhancements, or new capabilities.
- `major` (e.g., `0.x.y` → `1.0.0`): breaking changes or major milestone releases.

### How Versioning Works

`vite.config.ts` (`readAppBuildInfo()`) reads `package.json`'s `"version"` into `__APP_VERSION__`, `git rev-parse --short HEAD` into `__APP_BUILD_ID__`, and the build timestamp into `__APP_RELEASED_AT__`. `LocalStorageAppMetadataAdapter` persists and compares these values under `bookcase:app-meta:v1` to track `previousVersion` and `updatedAt` displayed in Settings.

### Required Commit, Push & Deploy Checklist

1. Bump `"version"` in `package.json` (`pnpm version patch --no-git-tag-version`, `minor`, `major`, or edit `package.json` directly).
2. Run `pnpm run check` (and `pnpm run test:e2e` for UI or behavioral changes).
3. Commit the changes including the bumped `package.json` so `__APP_BUILD_ID__` and `__APP_VERSION__` stay in lockstep.
4. Merge into `main` (`wt merge`) and push (`git push origin main`).
5. Deploy with `pnpm run cf:deploy` (production, default for app changes) or `pnpm run cf:preview` (preview when requested).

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
4. When finished and verified, proactively commit (with a bumped `package.json` version), integrate and clean up with `wt merge`, push `main` (`git push origin main`), and deploy new app versions with `pnpm run cf:deploy` (or remove a discarded worktree via `wt remove <branch-name>`).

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
