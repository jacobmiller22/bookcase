# Bookcase Online Mode — Architecture & Phased Implementation Blueprint

**Stack:** Cloudflare Workers + Workers Static Assets + D1 + KV + Hono + `arctic` + `jose`  
**Architecture Style:** Hexagonal Local-First Core + Opt-In Cloud Sync  
**Related Docs:** [Low-Level Design (V0 Local Core)](./LOW_LEVEL_DESIGN.md) · [Product Requirements (PRD)](./PRD.md)

---

## 1. Goals & Core Requirements

This blueprint defines the foundational architecture ("bones") to evolve **Bookcase** from a local-only iPhone-first PWA into an **opt-in online social reading & home-library platform** on the Cloudflare stack — while preserving 100% offline, local-by-default behavior for users who never create an account.

1. **Passwordless OAuth-Only Auth**: Support sign-in exclusively via OAuth (no passwords, no password-reset flows). **v1 Launch Scope**: launches with **Google Sign-In** only; Apple Sign-In is deferred (`oauth_accounts` retains `'apple'` support in D1 so re-enabling it later requires zero schema migration).
2. **Cloudflare Data Layer**: Use **Cloudflare D1** as the strongly consistent relational source of truth and **Cloudflare KV** for read-heavy edge caching and ephemeral OAuth state.
3. **Cloud-Synced Libraries**: Opt-in account users retain instant offline `localStorage` UX with automatic background sync to D1 and safe first-sign-in library reconciliation.
4. **"Strava for Books" Activity Posts**: Structured reading activity posts (progress updates with deltas, book started, finished, DNF, optional book added) with optional short reflections.
5. **Browsable User Libraries**: Users can view other users' books, reading statuses, and bookcase/shelf layouts.
6. **Follow Graph**: Users can follow other users and see their activity in a unified home feed.
7. **Public & Private Accounts**: Strava/Instagram model — public profiles are viewable by anyone with instant follow; private profiles require approving follow requests before revealing books or posts.
8. **Opt-In by Default**: Anonymous local mode remains the default first-run experience with zero login wall.

---

## 2. High-Level System Architecture & Cloudflare Stack

```mermaid
flowchart TB
    subgraph Client["iPhone-First PWA (src/)"]
        UI["src/ui (Library, Scan, Social, Settings)"]
        APP["src/application (LibraryService, AuthService, LibrarySyncService, SocialService)"]
        PORTS["src/ports (Repository, Auth, CloudSync, Social, Catalog, CoverCache)"]
        LOCAL["LocalStorageLibraryRepository + Sync Outbox (Offline-First)"]
        HTTP["HTTP Adapters (fetch /api/*, credentials: include)"]
        UI --> APP
        APP --> PORTS
        PORTS --> LOCAL
        PORTS --> HTTP
    end

    subgraph CF["Cloudflare Edge (bookcase Worker)"]
        ASSETS["Workers Static Assets (dist/ SPA)"]
        WORKER["Worker API (worker/index.ts — Hono)"]
        D1[("Cloudflare D1\n(Users, OAuth, Sessions,\nLibraries, Cases, Shelves,\nBooks, Follows, Posts)")]
        KV[("Cloudflare KV\n(Session Cache, OAuth State,\nApple/Google JWKS Cache)")]
        WORKER --> D1
        WORKER --> KV
    end

    subgraph IdP["Identity Providers"]
        APPLE["Sign in with Apple"]
        GOOGLE["Google OAuth / OIDC"]
    end

    Client -- "Static assets & SPA routes" --> ASSETS
    HTTP -- "runWorkerFirst: /api/*" --> WORKER
    WORKER -- "OIDC / OAuth 2.0" --> APPLE
    WORKER -- "OIDC / OAuth 2.0" --> GOOGLE
```

### 2.1 Target `cloudflare.config.ts`

Bookcase uses Cloudflare CLI (`cf`) and `cloudflare.config.ts`. Upgrading from an assets-only Worker to a full-stack Worker + Static Assets app adds `@cloudflare/vite-plugin` and a Worker entrypoint while isolating preview vs. production D1/KV bindings via `defineConfig(({ isPreview }) => ...)`:

```ts
// cloudflare.config.ts (target Phase 1 shape)
import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

export default defineConfig(({ isPreview }) => ({
  worker: {
    name: 'bookcase',
    compatibilityDate: '2026-12-27',
    entrypoint,
    domains: ['bookcase.jacobmiller22.com'],
    previewUrls: true,
    observability: {
      enabled: true,
      traces: { enabled: true },
    },
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*'],
    },
    env: {
      DB: bindings.d1({
        name: isPreview ? 'bookcase-preview' : 'bookcase-prod',
      }),
      KV: bindings.kv({
        id: isPreview ? '<PREVIEW_KV_ID>' : '<PROD_KV_ID>',
      }),
      APP_ORIGIN: bindings.text(
        isPreview ? '' : 'https://bookcase.jacobmiller22.com',
      ),
      ALLOW_DEV_AUTH: bindings.text(isPreview ? 'true' : 'false'),
      SESSION_SECRET: bindings.secret(),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      APPLE_CLIENT_ID: bindings.secret(),
      APPLE_TEAM_ID: bindings.secret(),
      APPLE_KEY_ID: bindings.secret(),
      APPLE_PRIVATE_KEY: bindings.secret(),
    },
  },
}));
```

### 2.2 D1 vs. KV Responsibility Split

| Storage | Role | Why |
| :--- | :--- | :--- |
| **D1 (`DB`)** | **Source of truth** for `users`, `oauth_accounts`, `sessions`, normalized `libraries` / `book_cases` / `shelves` / `library_books`, `follows`, and `posts`. | Strong consistency, relational joins (feeds, cross-user shelf browsing), foreign keys, atomic `db.batch()` sync transactions, cursor pagination. |
| **KV (`KV`)** | **Read-heavy edge cache & ephemeral state**:<br>1. `sess:<tokenHash>` session read cache (TTL = remaining session lifetime; deleted on logout/revocation)<br>2. `oauth:<state>` ephemeral PKCE/nonce/returnTo state (TTL = `600s`)<br>3. `jwks:apple` & `jwks:google` public signing keys (TTL = `6h`) | Low-latency global reads without hitting D1 on every authenticated request. Never used to store mutable relational state (libraries, follows, posts) where KV's eventual consistency would cause lost updates or stale privacy checks. |

### 2.3 Critical PWA Workbox Requirement (`vite.config.ts`)

`VitePWA` currently registers Workbox without excluding `/api/*` from SPA navigation fallbacks. When adding `/api/*` routes, `vite.config.ts` **must** configure:
- `workbox.navigateFallbackDenylist: [/^\/api\//]`
- A `NetworkOnly` runtime caching rule matching `/^\/api\/.*/i`

Without this, the Service Worker will intercept OAuth browser redirects (`/api/auth/google`, `/api/auth/apple`) and serve cached `index.html` instead of reaching the Worker.

---

## 3. Passwordless OAuth Authentication (Apple & Google Only)

Zero passwords, zero password resets, and zero email-verification flows.

### 3.1 Auth Stack & Session Cookies
- **Libraries**: `arctic` (Web Standards OAuth 2.0/OIDC client for Apple & Google) + `jose` (Web Crypto `id_token` verification & dynamic ES256 Apple `client_secret` JWT signing).
- **Identity Keying**: Strictly keyed on `(provider, provider_subject)` (`sub` claim) in `oauth_accounts` — never email. This handles Apple Hide My Email cleanly and allows linking both providers to one user account later.
- **Session Cookies**: Opaque 32-byte random token; its SHA-256 hex digest (`token_hash`) is stored in D1 `sessions` and cached in KV. The cookie is issued as:
  `__Host-bookcase_session=<token>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000` (30-day sliding window).
  First-party `HttpOnly` cookies persist reliably inside iOS Home Screen Standalone PWAs where third-party auth cookies fail.

### 3.2 OAuth + Session Sequence

```mermaid
sequenceDiagram
    participant PWA as Bookcase PWA (iOS/Web)
    participant W as Cloudflare Worker (/api/auth/*)
    participant KV as Cloudflare KV
    participant IdP as Apple / Google OIDC
    participant D1 as Cloudflare D1

    PWA->>W: GET /api/auth/apple (or /google)
    W->>KV: PUT oauth:<state> { verifier, nonce, returnTo } (TTL 600s)
    W-->>PWA: 302 Redirect to IdP + Set-Cookie oauth_state (SameSite=None; Secure for Apple)
    PWA->>IdP: User authenticates with Face ID / Google
    IdP->>W: Callback (POST form_post for Apple / GET query for Google)
    W->>KV: GET & DELETE oauth:<state> (verify state + cookie match)
    W->>IdP: Exchange code for tokens (verify id_token via KV-cached JWKS)
    W->>D1: Upsert oauth_accounts -> users (capture Apple first-login name)
    W->>D1: INSERT sessions (SHA-256 token_hash, 30d expiry)
    W->>KV: PUT sess:<tokenHash> { userId, expiresAt }
    W-->>PWA: 303/302 Redirect to / + Set-Cookie __Host-bookcase_session (HttpOnly; Secure; SameSite=Lax)
```

### 3.3 Apple Sign In Specifics & Preview Environment Strategy
- **`form_post` Cross-Site POST**: Apple requires `response_mode=form_post` when requesting `name email`. The callback handler reads `await request.formData()`, validates `state` against both a short-lived `SameSite=None; Secure` CSRF cookie and the one-time KV `oauth:<state>` entry, then issues a `303 See Other` redirect back to `/` with the `SameSite=Lax` session cookie.
- **First-Sign-In Name Only**: Apple sends `user={"name":{"firstName":...,"lastName":...}}` **only once** on initial consent. Persist it immediately as initial `display_name` (falling back to `"Reader"` if omitted), then route new accounts through a 1-screen onboarding sheet to choose a unique `@handle` and initial `public` / `private` setting.
- **Dynamic Client Secret**: Apple requires an ES256-signed JWT (`client_secret`) generated from `.p8` key + `APPLE_TEAM_ID` + `APPLE_KEY_ID` + `APPLE_CLIENT_ID`. Generate it on the fly via Web Crypto / `jose` with a 5-minute TTL (zero manual 6-month rotation).
- **Cloudflare Previews (`*.workers.dev`)**: Apple Sign In rejects arbitrary dynamic `*.workers.dev` callback subdomains. When `ALLOW_DEV_AUTH === 'true'` (preview and local dev only — hard-disabled in production), a gated `POST /api/auth/dev-login` persona switcher (`@alice`, `@bob_private`, etc.) enables testing multi-user follows, private profiles, cloud sync, and Playwright E2E on every preview deployment.

---

## 4. Relational Data Model (Cloudflare D1)

### 4.1 Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ oauth_accounts : "linked_to"
    users ||--o{ sessions : "has"
    users ||--o| libraries : "owns"
    libraries ||--o{ book_cases : "contains"
    book_cases ||--o{ shelves : "has"
    libraries ||--o{ library_books : "contains"
    book_cases |o--o{ library_books : "placed_in"
    shelves |o--o{ library_books : "placed_on"
    users ||--o{ follows : "follower"
    users ||--o{ follows : "followee"
    users ||--o{ posts : "authors"
    library_books |o--o{ posts : "references"
```

### 4.2 Initial D1 Migration (`migrations/0001_initial_online_mode.sql`)

Normalized tables mirror `src/domain/models.ts` so cloud sync maps cleanly to the existing domain model while enabling SQL queries across users' shelves, books, and activity feeds.

```sql
-- ============================================================
-- 1. USERS, OAUTH IDENTITIES & SESSIONS (Passwordless)
-- ============================================================

CREATE TABLE users (
  id TEXT PRIMARY KEY,                              -- UUID v4
  handle TEXT UNIQUE,                               -- Lowercase [a-z0-9_]{3,24}, set during onboarding
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  bio TEXT NOT NULL DEFAULT '',                     -- Max 160 chars
  visibility TEXT NOT NULL DEFAULT 'public'
    CHECK (visibility IN ('public', 'private')),
  onboarded_at TEXT,                                -- NULL until handle & visibility confirmed
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_users_handle_lower ON users (LOWER(handle));

CREATE TABLE oauth_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('apple', 'google')),
  provider_subject TEXT NOT NULL,                   -- Stable OIDC `sub` claim (never rely on email)
  email TEXT,                                       -- Optional / Apple Private Relay
  email_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (provider, provider_subject)
);

CREATE INDEX idx_oauth_accounts_user ON oauth_accounts (user_id);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,                      -- SHA-256 hex of opaque 32-byte cookie token
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  user_agent TEXT
);

CREATE INDEX idx_sessions_user ON sessions (user_id);
CREATE INDEX idx_sessions_expires ON sessions (expires_at);

-- ============================================================
-- 2. CLOUD LIBRARIES (Normalized Mirror of Domain Library)
-- ============================================================

CREATE TABLE libraries (
  id TEXT PRIMARY KEY,                              -- Matches Library.id
  owner_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  default_case_name TEXT,                           -- NULL => "Unorganized"
  revision INTEGER NOT NULL DEFAULT 1,              -- Monotonic optimistic-concurrency version
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE book_cases (
  id TEXT NOT NULL,
  library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,                                  -- Tombstone for offline merge
  PRIMARY KEY (library_id, id)
);

CREATE INDEX idx_book_cases_library_active
  ON book_cases (library_id, sort_order) WHERE deleted_at IS NULL;

CREATE TABLE shelves (
  id TEXT NOT NULL,
  library_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (library_id, id),
  FOREIGN KEY (library_id, case_id) REFERENCES book_cases(library_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_shelves_case_active
  ON shelves (library_id, case_id, sort_order) WHERE deleted_at IS NULL;

CREATE TABLE library_books (
  id TEXT NOT NULL,                                 -- Unique per physical copy
  library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  isbn13 TEXT,
  isbn10 TEXT,
  title TEXT NOT NULL,
  authors_json TEXT NOT NULL DEFAULT '[]',          -- JSON array of strings
  cover_url TEXT,
  published_year INTEGER,
  page_count INTEGER,

  -- Placement (both NULL => Unorganized; shelf_id NULL => direct-in-case)
  case_id TEXT,
  shelf_id TEXT,
  position INTEGER,

  -- Reading state (mirrors src/domain/models.ts ReadingState)
  reading_status TEXT NOT NULL DEFAULT 'unread'
    CHECK (reading_status IN ('unread', 'reading', 'read', 'dnf')),
  reading_progress_unit TEXT
    CHECK (reading_progress_unit IS NULL OR reading_progress_unit IN ('percentage', 'page')),
  reading_progress_value INTEGER,                   -- % value (0..100) or current page
  reading_progress_total INTEGER,                   -- Total pages when unit = 'page'
  reading_started_at TEXT,
  reading_finished_at TEXT,
  reading_updated_at TEXT,

  added_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (library_id, id)
);

CREATE INDEX idx_library_books_active
  ON library_books (library_id, case_id, shelf_id, position) WHERE deleted_at IS NULL;
CREATE INDEX idx_library_books_isbn13
  ON library_books (isbn13) WHERE deleted_at IS NULL AND isbn13 IS NOT NULL;
CREATE INDEX idx_library_books_reading
  ON library_books (library_id, reading_status, reading_updated_at DESC) WHERE deleted_at IS NULL;

-- ============================================================
-- 3. SOCIAL GRAPH (Follows & Private Account Follow Requests)
-- ============================================================

CREATE TABLE follows (
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
  created_at TEXT NOT NULL,
  responded_at TEXT,
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id != followee_id)
);

CREATE INDEX idx_follows_followee_status
  ON follows (followee_id, status, created_at DESC);
CREATE INDEX idx_follows_follower_status
  ON follows (follower_id, status, created_at DESC);

-- ============================================================
-- 4. ACTIVITY POSTS ("Strava for Books")
-- ============================================================

CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (
    type IN ('reading_progress', 'book_started', 'book_finished', 'book_dnf', 'book_added')
  ),
  library_id TEXT,
  library_book_id TEXT,                             -- Soft link; historical posts survive book deletion
  book_snapshot_json TEXT NOT NULL,                 -- Denormalized { title, authors, coverUrl, isbn13, pageCount }
  payload_json TEXT NOT NULL,                       -- Typed delta/milestone payload
  note TEXT,                                        -- Optional short user reflection (max 500 chars)
  visibility TEXT NOT NULL DEFAULT 'inherit'
    CHECK (visibility IN ('inherit', 'followers', 'private')),
  client_session_key TEXT,                          -- Coalesces rapid progress tweaks within a session
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX idx_posts_author_feed
  ON posts (author_id, created_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX idx_posts_session_coalesce
  ON posts (author_id, client_session_key)
  WHERE client_session_key IS NOT NULL AND deleted_at IS NULL;
```

**Design Notes:**
- `book_snapshot_json` ensures that if a user logs progress on a book today and later removes or lends out that physical copy, their historical Strava-style reading timeline remains intact.
- Future social tables (`post_kudos`, `post_comments`, `user_blocks`) are purely additive migrations (`0002_*.sql`) with zero breaking changes.

---

## 5. Opt-In Local-First Cloud Sync & Reconciliation

Bookcase remains **local by default**: `LocalStorageLibraryRepository` stays the synchronous persistence layer so scanning, browsing shelves, and logging progress always execute at 0ms latency offline.

### 5.1 Storage Namespace Separation
- **Local / Anonymous Mode**: `bookcase:library:v1:local-user` (unchanged).
- **Signed-In Mode**: `bookcase:library:v1:<userId>` + sync metadata `bookcase:sync:v1:<userId>` (`{ lastSyncedRevision, dirty, pendingTombstones, lastSyncedAt, lastError }`).

### 5.2 First-Sign-In Library Migration Matrix

| Local Library (`local-user`) | Cloud Library (`userId`) | Behavior |
| :--- | :--- | :--- |
| Populated | Empty (new account) | Auto-upload local library to cloud, re-key `ownerId` to `userId` (keep backup copy). |
| Empty | Populated (returning device) | Auto-hydrate local cache from cloud. |
| Populated | Populated (different device) | Prompt user in a bottom sheet: **(1) Merge both** *(Recommended — union by ID + ISBN dedupe)*, **(2) Use cloud library** *(preserves local backup first)*, or **(3) Cancel & stay local**. |
| Empty | Empty | Initialize empty synced library. |

### 5.3 Background Sync & Conflict Resolution
1. Every mutation in `LibraryService` writes synchronously to `localStorage` and notifies `LibrarySyncService`.
2. `LibrarySyncService` marks state `dirty`, records entity tombstones for deletes (`deletedCaseIds`, `deletedShelfIds`, `deletedBookIds`), and debounces a push (`1500ms`, flushed on `visibilitychange: hidden` / `pagehide`, retried on `online`).
3. `PUT /api/me/library` sends `{ baseRevision, library, tombstones }`:
   - If `baseRevision === libraries.revision`: atomically upserts/soft-deletes rows in D1 via `env.DB.batch([...])`, increments `revision`, and returns `{ revision, updatedAt }`.
   - If mismatch (`409 Conflict` + latest remote snapshot + remote tombstones): client runs a pure deterministic domain function `mergeLibraries(local, remote, localTombstones, remoteTombstones)` (per-entity LWW using `updatedAt` / `reading.updatedAt`; newer tombstones win), saves merged snapshot locally, and retries push once.
4. On app launch / foreground resume (while signed in & online), client checks `GET /api/me/library?sinceRevision=<n>` (`304 Not Modified` when unchanged).
5. **Sign Out**: User chooses *"Keep a local copy on this device"* (copies snapshot back to `local-user`) or *"Remove from this device"* (clears `userId` cache and returns cleanly to local mode).

---

## 6. Privacy, Follow Graph & Viewing Friends' Libraries

Bookcase follows the **Strava / Instagram** privacy model, enforced server-side on every read:

```ts
export function canViewUserContent(params: {
  viewerId: string | null;
  targetUserId: string;
  targetVisibility: 'public' | 'private';
  followStatus: 'none' | 'pending' | 'accepted';
}): boolean {
  if (params.viewerId !== null && params.viewerId === params.targetUserId) {
    return true;
  }
  if (params.targetVisibility === 'public') {
    return true;
  }
  return params.followStatus === 'accepted';
}
```

### 6.1 Access Matrix

| Endpoint / Resource | Public Account (Anyone, incl. signed-out) | Private Account (Non-Follower / Pending) | Private Account (Accepted Follower / Self) |
| :--- | :--- | :--- | :--- |
| Profile Header (`@handle`, name, avatar, bio, counts, follow state) | Allowed | Allowed (minimal header + lock badge) | Allowed |
| Cases, Shelves & Books (`GET /api/users/:handle/library`) | Allowed (read-only) | `403 PRIVATE_PROFILE` | Allowed (read-only) |
| Reading Activity Posts (`GET /api/users/:handle/posts`) | Allowed | `403 PRIVATE_PROFILE` | Allowed |
| Follow (`POST /api/users/:handle/follow`) | Creates `status = 'accepted'` immediately *(requires sign-in)* | Creates `status = 'pending'` request *(requires sign-in)* | Idempotent no-op |

### 6.2 Privacy Transitions & Shareable Profiles
- **Private → Public**: Offers option to auto-accept all currently `pending` follow requests.
- **Public → Private**: Existing `accepted` followers remain approved; new follow attempts become `pending`. Users can also remove any individual follower (`DELETE /api/me/followers/:followerId`).
- **Shareable Public URLs**: Public profiles support direct deep links (`/u/:handle`) rendered by the read-only Friend Profile & Bookshelf Viewer.

---

## 7. "Strava for Books" Activity Posts & Feed

### 7.1 Structured Post Types & Payloads

| Post `type` | Trigger | `payload_json` Example | Feed Copy Example |
| :--- | :--- | :--- | :--- |
| `reading_progress` | Reading progress logged (page or %) | `{ "from": { "unit": "page", "current": 120, "total": 412 }, "to": { "unit": "page", "current": 168, "total": 412 }, "deltaPages": 48, "deltaPct": 12 }` | *Read 48 pages of **Dune** (p. 120 → 168 · 41%)* |
| `book_started` | Status transitions to `reading` | `{ "fromStatus": "unread" }` | *Started reading **Dune*** |
| `book_finished` | Status transitions to `read` (or 100%) | `{ "startedAt": "...", "finishedAt": "...", "pageCount": 412 }` | *Finished **Dune*** |
| `book_dnf` | Status transitions to `dnf` | `{ "atProgress": { "unit": "percentage", "value": 34 } }` | *Stopped reading **Dune** at 34%* |
| `book_added` *(opt-in)* | Book added to a shelf (off by default for bulk scans) | `{ "caseName": "Living Room", "shelfName": "Top Shelf" }` | *Shelved **Dune** in Living Room › Top Shelf* |

### 7.2 Preventing Slider & Keystroke Post Spam
`ReadingProgressControls` commits reading state on every slider tick and page input change so local storage stays instant. To avoid generating spam posts:
1. **Session-Level Post Capture**: `LogReadingProgressSheet` and `BookDetailSheet` snapshot `initialReadingState` when opened and (when signed in) expose an optional **"Add a note…"** field + **"Share to feed"** toggle (default ON for progress/completions).
2. **Emit on Commit / Sheet Close**: When the user taps **Done** (or closes the sheet after a net change), a single post with the full `initial → final` delta is queued/published.
3. **Server-Side Coalescing Window**: `POST /api/posts` accepts `clientSessionKey` (`<bookId>:<15minBucket>`). If the user tweaks progress on the same book again within 15 minutes, the Worker updates the existing `reading_progress` post's `to` value and `delta` rather than double-posting.

### 7.3 Pull-on-Read Home Feed
`GET /api/feed?cursor=<createdAt>|<id>&limit=20` queries D1 directly for posts authored by the signed-in user or users in `follows` where `follower_id = :me AND status = 'accepted'`, respecting `posts.visibility` (`'private'` visible only to author; `'inherit'` / `'followers'` visible to accepted followers). Pull-on-read avoids fan-out write complexity and guarantees immediate consistency on unfollow, follower removal, or post deletion.

---

## 8. REST API Surface & Hexagonal Codebase Layout

### 8.1 REST Endpoints (`worker/routes/`)
- **Health**: `GET /api/health`
- **Auth & Account**: `GET /api/auth/me`, `GET /api/auth/google`, `GET /api/auth/google/callback`, `GET /api/auth/apple`, `POST /api/auth/apple/callback`, `POST /api/auth/logout`, `POST /api/auth/dev-login` *(preview/dev only)*, `POST /api/me/onboarding`, `PATCH /api/me/profile`, `DELETE /api/me`
- **Cloud Library Sync**: `GET /api/me/library?sinceRevision=<n>`, `PUT /api/me/library`
- **Users & Follow Graph**: `GET /api/users/search?q=<query>&limit=20`, `GET /api/users/:handle`, `GET /api/users/:handle/library`, `GET /api/users/:handle/posts?cursor=&limit=20`, `POST /api/users/:handle/follow`, `DELETE /api/users/:handle/follow`, `GET /api/me/follow-requests`, `POST /api/me/follow-requests/:followerId/accept`, `POST /api/me/follow-requests/:followerId/reject`, `DELETE /api/me/followers/:followerId`
- **Activity Posts & Feed**: `GET /api/feed?cursor=&limit=20`, `POST /api/posts`, `PATCH /api/posts/:id`, `DELETE /api/posts/:id`

### 8.2 Hexagonal Directory Layout

```text
bookcase/
├── cloudflare.config.ts            # Worker entrypoint + D1 + KV + Static Assets + preview isolation
├── migrations/
│   └── 0001_initial_online_mode.sql
├── worker/                         # Cloudflare Worker backend (separate tsconfig.worker.json)
│   ├── index.ts                    # Hono app entrypoint & middleware (Origin/CSRF, auth, errors)
│   ├── env.ts                      # Typed Env inferred from cloudflare.config.ts
│   ├── auth/                       # apple.ts, google.ts, sessions.ts, permissions.ts, devAuth.ts
│   ├── db/                         # D1 query helpers & atomic batch writers
│   └── routes/                     # auth.ts, me.ts, library.ts, users.ts, follows.ts, posts.ts, feed.ts
└── src/
    ├── domain/
    │   ├── social.ts               # Pure types: UserProfile, FollowRelation, ActivityPost, Visibility
    │   ├── sync.ts                 # Pure deterministic mergeLibraries() & SyncTombstones
    │   └── models.ts               # Unchanged for local users
    ├── ports/
    │   ├── AuthPort.ts
    │   ├── CloudLibrarySyncPort.ts
    │   └── SocialPort.ts
    ├── application/
    │   ├── AuthService.ts
    │   ├── LibrarySyncService.ts   # Subscribes to LibraryService mutations, debounces push/pull
    │   └── SocialService.ts
    ├── adapters/
    │   ├── api/                    # HttpAuthAdapter, HttpCloudLibrarySyncAdapter, HttpSocialAdapter
    │   └── inMemory/               # In-memory test doubles for Auth, Sync, Social
    ├── composition/
    │   ├── createAppContainer.ts   # Wires new services into AppContainer
    │   └── AppContext.tsx          # Adds useAuth(), useSyncStatus(), useSocialService()
    └── ui/
        ├── views/
        │   ├── SettingsView.tsx    # Account card (Apple/Google sign-in, Handle, Privacy, Sync status)
        │   ├── SocialView.tsx      # Feed, Discover/Search, Follow Requests, Profile
        │   └── PublicProfileView.tsx # Read-only friend bookcase/shelf viewer & activity
        └── components/
            ├── OnboardingSheet.tsx # First-login @handle + privacy + local library merge choice
            └── LogReadingProgressSheet.tsx # Optional note + "Share to feed" toggle when signed in
```

Worker code lives in top-level `worker/` (with `tsconfig.worker.json`) rather than `src/`, keeping frontend Vite bundling, Vitest jsdom tests, and hexagonal `eslint.config.js` layer boundaries cleanly isolated from Workers runtime types.

---

## 9. Phased Implementation Roadmap & Verification Strategy

Each phase is executed in its own Worktrunk (`wt`) branch, bumped in `package.json`, verified with `pnpm run check` + `pnpm run test:e2e`, and deployed as a Cloudflare Worker Preview (`pnpm run cf:preview`):

1. **Phase 1 — Full-Stack Cloudflare Worker, D1 & KV Foundation ("The Bones")**: Add `@cloudflare/vite-plugin`, `hono`, `worker/index.ts`, `tsconfig.worker.json`, `cloudflare.config.ts` with `isPreview`-isolated D1 & KV bindings, `migrations/0001_initial_online_mode.sql`, Workbox `navigateFallbackDenylist: [/^\/api\//]`, and `GET /api/health`.
2. **Phase 2 — Passwordless OAuth (Apple + Google), Sessions & Onboarding**: Implement `arctic` + `jose` Apple (`form_post`) & Google OIDC callbacks, D1 `users`/`oauth_accounts`/`sessions`, KV session & JWKS caching, gated preview persona switcher (`ALLOW_DEV_AUTH`), `AuthPort`/`AuthService`, Settings account section, and `OnboardingSheet`.
3. **Phase 3 — Opt-In Local-First Cloud Library Sync**: Implement `GET/PUT /api/me/library` with normalized D1 batch writes & `revision` optimistic concurrency, pure `mergeLibraries()`, `LibrarySyncService` offline dirty queue & retry, and first-sign-in upload/merge prompt.
4. **Phase 4 — Follow Graph, Privacy Enforcement & Viewing Friends' Bookcases**: Implement user search, `GET /api/users/:handle`, `GET /api/users/:handle/library`, follow/unfollow, private follow request inbox (accept/reject/remove follower), centralized `canViewUserContent` enforcement, `/u/:handle` deep links, and read-only friend bookshelf viewer.
5. **Phase 5 — "Strava for Books" Activity Posts & Social Feed**: Implement `POST/PATCH/DELETE /api/posts`, `GET /api/feed`, `GET /api/users/:handle/posts`, post capture with progress deltas + optional note + 15-minute `client_session_key` coalescing, and full `SocialView`.

### Verification Strategy
- **Automated**: `pnpm run check` (`typecheck` across `src/` & `worker/`, `eslint`, `vitest` unit/adapter/Worker+D1+KV tests, `build`) + `pnpm run test:e2e` (Playwright `390×844` verifying zero local-mode regressions plus multi-user online flows via preview personas).
- **Manual**: iPhone Safari Add-to-Home-Screen testing with real Apple & Google sign-in on `bookcase.jacobmiller22.com` and Airplane Mode offline-edit → reconnect sync checks.

---

## 10. Decisions Intentionally Deferred

- **Cloudflare R2 Custom Avatars & Cover Uploads**: Initial phases store existing Open Library `coverUrl` strings in D1 and cache covers client-side via `BrowserCoverCacheAdapter`.
- **Social Engagement Extensions**: Kudos (`post_kudos`), comments (`post_comments`), and user blocks (`user_blocks`).
- **Real-Time Push / WebSockets / Durable Objects**: Pull-on-read + foreground refresh is sufficient initially.
- **Multi-Library per User** and **Email / Web Push Notifications**.
