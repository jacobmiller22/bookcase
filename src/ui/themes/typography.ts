/**
 * Canonical semantic typography roles for Bookcase.
 *
 * Every UI text element (outside miniature 3D physical book geometry in
 * `Book3D.tsx` and `BookCoverPoster.tsx`) must use one of these `.type-*`
 * classes defined in `src/index.css`, and every theme must define all five
 * `--type-<role>-*` custom properties for each role.
 *
 * Roles:
 * - `heading`: Top-level view, cabinet cornice, and primary entity headings.
 * - `title`: Sheet titles, secondary headers, plinth book titles, and theme card names.
 * - `item`: List row titles, navigation items, and radio/action option titles.
 * - `body`: Standard prose, form inputs, and search fields.
 * - `control`: Primary/secondary 44px+ buttons and form actions.
 * - `control-sm`: Compact 36px–40px pills, toolbar chips, and segmented tabs.
 * - `overline`: Uppercase section headers and form field labels.
 * - `caption`: Supporting metadata, subtitles, authors, hints, and status messages.
 * - `badge`: Status pills, count chips, shelf plaques, and position tags.
 * - `mono`: Case-sensitive confirmation phrases, ISBNs, and build IDs.
 */
export const TYPOGRAPHY_ROLES = [
  'heading',
  'title',
  'item',
  'body',
  'control',
  'control-sm',
  'overline',
  'caption',
  'badge',
  'mono',
] as const;

export type TypographyRole = (typeof TYPOGRAPHY_ROLES)[number];

export const TYPOGRAPHY_TOKEN_SUFFIXES = [
  'family',
  'size',
  'leading',
  'weight',
  'tracking',
] as const;

export type TypographyTokenSuffix = (typeof TYPOGRAPHY_TOKEN_SUFFIXES)[number];
