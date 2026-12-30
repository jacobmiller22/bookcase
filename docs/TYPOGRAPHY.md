# Bookcase Typography Design Standard

Bookcase uses a **theme-aware semantic typography system** defined in [`src/index.css`](../src/index.css) and [`src/ui/themes/typography.ts`](../src/ui/themes/typography.ts). Every theme pairs its own display voice with legible system UI body and monospace voices, calibrated for optical balance at `390×844` (iPhone-first PWA).

---

## 1. The 3 Font Voices

Each theme defines three base font-family tokens:

| Token | Purpose | Dark Academia | Pixel RPG |
| :--- | :--- | :--- | :--- |
| `--theme-font-display` | Literary/theme identity: view headings, cabinet cornices, sheet titles, plinth book titles, theme cards | `'Cormorant Garamond', Georgia, 'Times New Roman', serif` | `'Silkscreen', ui-monospace, SFMono-Regular, Menlo, monospace` |
| `--theme-font-body` | High-legibility UI copy: list items, prose, inputs, buttons, metadata captions | `system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` | `system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` |
| `--theme-font-mono` | Exact-character data: ISBNs, build IDs, case-sensitive confirmation phrases (`<code>`) | `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` | `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` |

> **Why `--theme-font-mono` stays system monospace in Pixel RPG:** Silkscreen renders all glyphs as uppercase-height pixel blocks, which would obscure case-sensitive confirmation phrases (e.g. `delete entire library`) and reduce readability for ISBN strings.

---

## 2. The 10 Semantic Typography Roles

UI components **must** use `.type-*` classes rather than raw Tailwind font-size (`text-xs`, `text-sm`, `text-[15px]`) or font-family (`font-mono`, `font-serif`, inline `fontFamily`) utilities.

| Class | Role & Usage | Dark Academia (`family` / `size` / `weight` / `leading` / `tracking`) | Pixel RPG (`family` / `size` / `weight` / `leading` / `tracking`) |
| :--- | :--- | :--- | :--- |
| `.type-heading` | Top bar title, sidebar brand, cabinet cornice `h2`, book detail title, empty-state `h2` | Display · `22px` (`1.375rem`) · `700` · `1.2` · `-0.01em` | Display · `15px` (`0.9375rem`) · `700` · `1.3` · `0.02em` |
| `.type-title` | Bottom sheet `h2`, bottom plinth book title, theme card name, scan result title | Display · `19px` (`1.1875rem`) · `700` · `1.25` · `-0.005em` | Display · `13px` (`0.8125rem`) · `700` · `1.35` · `0.01em` |
| `.type-item` | List row titles, sidebar nav items, radio option titles, shelf names | Body · `14px` (`0.875rem`) · `600` · `1.35` · `0em` | Body · `14px` (`0.875rem`) · `600` · `1.35` · `0em` |
| `.type-body` | Standard prose, `<input>` fields, search inputs, author lines in detail/scan views | Body · `14px` (`0.875rem`) · `400` · `1.45` · `0em` | Body · `14px` (`0.875rem`) · `400` · `1.45` · `0em` |
| `.type-control` | Primary/secondary `44px+` buttons and form actions | Body · `14px` (`0.875rem`) · `600` · `1.2` · `0em` | Body · `14px` (`0.875rem`) · `600` · `1.2` · `0em` |
| `.type-control-sm` | Compact `36px–40px` pills (case switcher, `+ Add Bookcase`, `Manage`, status tabs) | Body · `13px` (`0.8125rem`) · `600` · `1.2` · `0em` | Body · `13px` (`0.8125rem`) · `600` · `1.2` · `0em` |
| `.type-overline` | Uppercase section headers and form `<label>`s (`text-transform: uppercase`) | Body · `12px` (`0.75rem`) · `600` · `1.3` · `0.06em` | Display · `11px` (`0.6875rem`) · `400` · `1.35` · `0.04em` |
| `.type-caption` | Supporting metadata, subtitles, authors, helper text, error/status banners | Body · `12px` (`0.75rem`) · `400` · `1.4` · `0em` | Body · `12px` (`0.75rem`) · `400` · `1.4` · `0em` |
| `.type-badge` | Status pills, count chips, shelf plaques, position tags (`#1`), `Soon` / `Preview` tags | Body · `11px` (`0.6875rem`) · `600` · `1.2` · `0.015em` | Display · `10px` (`0.625rem`) · `400` · `1.2` · `0.02em` |
| `.type-mono` | ISBNs, build IDs, confirmation `<code>` phrases | Mono · `12px` (`0.75rem`) · `600` · `1.35` · `0.02em` | Mono · `12px` (`0.75rem`) · `600` · `1.35` · `0.02em` |

All `.type-*` classes live inside `@layer components` in `src/index.css` so utility overrides like `font-medium`, `font-semibold`, `italic`, or `tabular-nums` compose cleanly when needed.

---

## 3. Rules for Adding New Themes

1. Define the theme block using `[data-theme="<theme-id>"]` (not `:root[data-theme=...]`) so scoped previews like `ThemePreviewCard` render the theme's own typography tokens.
2. Define `--theme-font-display`, `--theme-font-body`, and `--theme-font-mono`.
3. Define all 5 custom properties (`--type-<role>-family`, `--type-<role>-size`, `--type-<role>-leading`, `--type-<role>-weight`, `--type-<role>-tracking`) for all 10 roles in `TYPOGRAPHY_ROLES`, calibrated so display fonts match the optical rhythm of existing themes.
4. Run `pnpm run check` — [`src/ui/themes/__tests__/typographyStandard.test.ts`](../src/ui/themes/__tests__/typographyStandard.test.ts) mechanically verifies every theme in `THEME_IDS`.

---

## 4. Intentional Exception: Miniature 3D Book Geometry

[`Book3D.tsx`](../src/ui/components/Book3D.tsx) and [`BookCoverPoster.tsx`](../src/ui/components/BookCoverPoster.tsx) render miniature physical book spines, back covers, and fallback covers scaled proportionally to physical millimeter/pixel book dimensions (`width`, `height`, `depth`). Those surfaces are exempt from `.type-*` UI roles.
