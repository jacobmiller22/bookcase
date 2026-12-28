import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useCoverCache, useThemeId } from '../../composition/AppContext';
import type { LibraryBook } from '../../domain/models';
import type { ThemeId } from '../../domain/themes';
import type { ShelfBookMetric } from '../components/shelfCarouselPhysics';
import { isWebGL2Supported } from './webglSupport';
import { getWebGLThemePreset } from './webglThemePresets';

export interface ShelfRowRegistration {
  readonly rowId: string;
  readonly stageRef: React.RefObject<HTMLDivElement | null>;
  readonly books: readonly LibraryBook[];
  readonly metrics: readonly ShelfBookMetric[];
  readonly scrollIndexRef: React.MutableRefObject<number>;
  readonly dragVelocityRef: React.MutableRefObject<number>;
}

export interface ShelfWebGLContextValue {
  readonly isWebGLActive: boolean;
  readonly registerRow: (registration: ShelfRowRegistration) => void;
  readonly unregisterRow: (rowId: string) => void;
  readonly markDirty: () => void;
}

const noop = () => undefined;

const FALLBACK_CONTEXT: ShelfWebGLContextValue = {
  isWebGLActive: false,
  registerRow: noop,
  unregisterRow: noop,
  markDirty: noop,
};

const ShelfWebGLContext =
  createContext<ShelfWebGLContextValue>(FALLBACK_CONTEXT);

interface ShelfBookcaseRendererLike {
  syncRows: (rows: ReadonlyMap<string, ShelfRowRegistration>) => void;
  setTheme: (themeId: ThemeId) => void;
  markDirty: () => void;
  dispose: () => void;
}

interface ShelfWebGLProviderProps {
  readonly cabinetBodyRef: React.RefObject<HTMLDivElement | null>;
  readonly corniceRef: React.RefObject<HTMLDivElement | null>;
  readonly switcherRef: React.RefObject<HTMLDivElement | null>;
  readonly bottomPlinthRef: React.RefObject<HTMLDivElement | null>;
  readonly children: React.ReactNode;
}

export const ShelfWebGLProvider: React.FC<ShelfWebGLProviderProps> = ({
  cabinetBodyRef,
  corniceRef,
  switcherRef,
  bottomPlinthRef,
  children,
}) => {
  const coverCache = useCoverCache();
  const themeId = useThemeId();
  const [webglSupported] = useState<boolean>(() => isWebGL2Supported());
  const [webglFailed, setWebglFailed] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rowsRef = useRef<Map<string, ShelfRowRegistration>>(new Map());
  const rendererRef = useRef<ShelfBookcaseRendererLike | null>(null);
  const themeIdRef = useRef<ThemeId>(themeId);
  themeIdRef.current = themeId;

  const isWebGLActive = webglSupported && !webglFailed;
  const themePreset = getWebGLThemePreset(themeId);

  const markDirty = useCallback(() => {
    rendererRef.current?.markDirty();
  }, []);

  const registerRow = useCallback((registration: ShelfRowRegistration) => {
    rowsRef.current.set(registration.rowId, registration);
    rendererRef.current?.syncRows(rowsRef.current);
    rendererRef.current?.markDirty();
  }, []);

  const unregisterRow = useCallback((rowId: string) => {
    if (rowsRef.current.delete(rowId)) {
      rendererRef.current?.syncRows(rowsRef.current);
      rendererRef.current?.markDirty();
    }
  }, []);

  useEffect(() => {
    if (!isWebGLActive) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let instance: ShelfBookcaseRendererLike | null = null;

    const handleScrollOrResize = () => {
      instance?.markDirty();
    };

    window.addEventListener('scroll', handleScrollOrResize, { passive: true });
    window.addEventListener('resize', handleScrollOrResize, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && cabinetBodyRef.current) {
      resizeObserver = new ResizeObserver(() => {
        instance?.markDirty();
      });
      resizeObserver.observe(cabinetBodyRef.current);
    }

    void import('./ShelfBookcaseRenderer')
      .then(({ ShelfBookcaseRenderer }) => {
        if (disposed || !canvasRef.current) return;
        try {
          instance = new ShelfBookcaseRenderer({
            canvas: canvasRef.current,
            coverCache,
            cabinetBodyRef,
            corniceRef,
            switcherRef,
            bottomPlinthRef,
            themeId: themeIdRef.current,
          });
          rendererRef.current = instance;
          instance.syncRows(rowsRef.current);
          instance.markDirty();
        } catch {
          setWebglFailed(true);
        }
      })
      .catch(() => {
        if (!disposed) {
          setWebglFailed(true);
        }
      });

    return () => {
      disposed = true;
      window.removeEventListener('scroll', handleScrollOrResize);
      window.removeEventListener('resize', handleScrollOrResize);
      resizeObserver?.disconnect();
      rendererRef.current = null;
      instance?.dispose();
    };
  }, [
    isWebGLActive,
    coverCache,
    cabinetBodyRef,
    corniceRef,
    switcherRef,
    bottomPlinthRef,
  ]);

  useEffect(() => {
    if (!isWebGLActive) return;
    rendererRef.current?.setTheme(themeId);
  }, [isWebGLActive, themeId]);

  const contextValue = useMemo<ShelfWebGLContextValue>(
    () => ({
      isWebGLActive,
      registerRow,
      unregisterRow,
      markDirty,
    }),
    [isWebGLActive, registerRow, unregisterRow, markDirty],
  );

  return (
    <ShelfWebGLContext.Provider value={contextValue}>
      {children}
      {isWebGLActive && (
        <canvas
          ref={canvasRef}
          data-testid="shelf-webgl-canvas"
          data-renderer="webgl2"
          data-theme={themeId}
          aria-hidden="true"
          className={`pointer-events-none fixed inset-0 z-10 h-full w-full ${
            themePreset.pixelatedCanvas ? 'theme-pixel-canvas' : ''
          }`.trim()}
        />
      )}
    </ShelfWebGLContext.Provider>
  );
};

export function useShelfWebGL(): ShelfWebGLContextValue {
  return useContext(ShelfWebGLContext);
}
