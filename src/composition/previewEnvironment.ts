const PRODUCTION_HOSTNAMES: ReadonlySet<string> = new Set([
  'bookcase.jacobmiller22.com',
]);

export interface PreviewEnvironmentInput {
  readonly hostname?: string;
  readonly search?: string;
  readonly envFlag?: string;
}

export function isPreviewEnvironment(input?: PreviewEnvironmentInput): boolean {
  const hostname = (
    input?.hostname ??
    (typeof window !== 'undefined' ? window.location.hostname : '')
  )
    .trim()
    .toLowerCase();

  if (!hostname || PRODUCTION_HOSTNAMES.has(hostname)) {
    return false;
  }

  const search =
    input?.search ??
    (typeof window !== 'undefined' ? window.location.search : '');
  const previewParam = new URLSearchParams(search)
    .get('preview')
    ?.trim()
    .toLowerCase();

  if (previewParam === '0' || previewParam === 'false') {
    return false;
  }

  if (hostname.endsWith('.workers.dev')) {
    return true;
  }

  if (previewParam === '1' || previewParam === 'true') {
    return true;
  }

  const envFlag =
    input?.envFlag ??
    (typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_PREVIEW_SEED as string | undefined)
      : undefined);
  if (envFlag === '1' || envFlag === 'true') {
    return true;
  }

  return false;
}
