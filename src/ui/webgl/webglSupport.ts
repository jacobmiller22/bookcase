let cachedWebGL2Support: boolean | null = null;

/**
 * Checks whether the current runtime supports WebGL2.
 * Result is cached after the first probe and returns false safely in SSR/jsdom.
 */
export function isWebGL2Supported(): boolean {
  if (cachedWebGL2Support !== null) {
    return cachedWebGL2Support;
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    cachedWebGL2Support = false;
    return false;
  }

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      powerPreference: 'high-performance',
    });
    cachedWebGL2Support = Boolean(gl);
  } catch {
    cachedWebGL2Support = false;
  }

  return cachedWebGL2Support;
}

/**
 * Returns the device pixel ratio clamped to [1, maxDpr] (default maxDpr = 2.5).
 */
export function getClampedDevicePixelRatio(maxDpr = 2.5): number {
  if (typeof window === 'undefined') {
    return 1;
  }

  const rawDpr = window.devicePixelRatio;
  const dpr =
    typeof rawDpr === 'number' && Number.isFinite(rawDpr) && rawDpr > 0
      ? rawDpr
      : 1;
  return Math.min(maxDpr, Math.max(1, dpr));
}

/**
 * Returns true if the user has requested reduced motion via media query.
 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
