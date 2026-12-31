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
  readonly canvasRef: React.RefObject<HTMLCanvasElement | null>;
  readonly books: readonly LibraryBook[];
  readonly metrics: readonly ShelfBookMetric[];
  readonly scrollIndexRef: React.MutableRefObject<number>;
  readonly dragVelocityRef: React.MutableRefObject<number>;
}

export interface ShelfWebGLContextValue {
  readonly isWebGLActive: boolean;
  readonly registerRow: (registration: ShelfRowRegistration) => void;
  readonly unregisterRow: (rowId: string) => void;
  readonly setLiveRow: (rowId: string) => void;
  readonly markDirty: (rowId?: string) => void;
}

const noop = () => undefined;

const FALLBACK_CONTEXT: ShelfWebGLContextValue = {
  isWebGLActive: false,
  registerRow: noop,
  unregisterRow: noop,
  setLiveRow: noop,
  markDirty: noop,
};

const ShelfWebGLContext =
  createContext<ShelfWebGLContextValue>(FALLBACK_CONTEXT);

interface ShelfWebGLCanvasContextValue {
  readonly isWebGLActive: boolean;
  readonly themeId: ThemeId;
  readonly pixelatedCanvas: boolean;
  readonly setCanvasEl: (el: HTMLCanvasElement | null) => void;
}

const ShelfWebGLCanvasContext = createContext<ShelfWebGLCanvasContextValue>({
  isWebGLActive: false,
  themeId: 'dark-academia',
  pixelatedCanvas: false,
  setCanvasEl: noop,
});

interface ShelfBookcaseRendererLike {
  syncRows: (rows: ReadonlyMap<string, ShelfRowRegistration>) => void;
  setTheme: (themeId: ThemeId) => void;
  setLiveRow: (rowId: string) => void;
  markDirty: (rowId?: string) => void;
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
  children,
}) => {
  const coverCache = useCoverCache();
  const themeId = useThemeId();
  const [webglSupported] = useState<boolean>(() => isWebGL2Supported());
  const [webglFailed, setWebglFailed] = useState(false);

  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const rowsRef = useRef<Map<string, ShelfRowRegistration>>(new Map());
  const rendererRef = useRef<ShelfBookcaseRendererLike | null>(null);
  const themeIdRef = useRef<ThemeId>(themeId);
  themeIdRef.current = themeId;

  const isWebGLActive = webglSupported && !webglFailed;
  const themePreset = getWebGLThemePreset(themeId);

  const markDirty = useCallback((rowId?: string) => {
    rendererRef.current?.markDirty(rowId);
  }, []);

  const setLiveRow = useCallback((rowId: string) => {
    rendererRef.current?.setLiveRow(rowId);
  }, []);

  const registerRow = useCallback((registration: ShelfRowRegistration) => {
    rowsRef.current.set(registration.rowId, registration);
    rendererRef.current?.syncRows(rowsRef.current);
    rendererRef.current?.markDirty(registration.rowId);
  }, []);

  const unregisterRow = useCallback((rowId: string) => {
    if (rowsRef.current.delete(rowId)) {
      rendererRef.current?.syncRows(rowsRef.current);
      rendererRef.current?.markDirty();
    }
  }, []);

  useEffect(() => {
    if (!isWebGLActive || !canvasEl) return;

    let disposed = false;
    let instance: ShelfBookcaseRendererLike | null = null;

    const handleResize = () => {
      instance?.markDirty();
    };

    window.addEventListener('resize', handleResize, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && cabinetBodyRef.current) {
      resizeObserver = new ResizeObserver(() => {
        instance?.markDirty();
      });
      resizeObserver.observe(cabinetBodyRef.current);
    }

    void import('./ShelfBookcaseRenderer')
      .then(({ ShelfBookcaseRenderer }) => {
        if (disposed) return;
        try {
          instance = new ShelfBookcaseRenderer({
            canvas: canvasEl,
            coverCache,
            cabinetBodyRef,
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
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
      rendererRef.current = null;
      instance?.dispose();
    };
  }, [
    isWebGLActive,
    canvasEl,
    coverCache,
    cabinetBodyRef,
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
      setLiveRow,
      markDirty,
    }),
    [isWebGLActive, registerRow, unregisterRow, setLiveRow, markDirty],
  );

  const canvasContextValue = useMemo<ShelfWebGLCanvasContextValue>(
    () => ({
      isWebGLActive,
      themeId,
      pixelatedCanvas: themePreset.pixelatedCanvas,
      setCanvasEl,
    }),
    [isWebGLActive, themeId, themePreset.pixelatedCanvas],
  );

  return (
    <ShelfWebGLContext.Provider value={contextValue}>
      <ShelfWebGLCanvasContext.Provider value={canvasContextValue}>
        {children}
      </ShelfWebGLCanvasContext.Provider>
    </ShelfWebGLContext.Provider>
  );
};

export const ShelfWebGLCanvas: React.FC = () => {
  const { isWebGLActive, themeId, pixelatedCanvas, setCanvasEl } = useContext(
    ShelfWebGLCanvasContext,
  );
  if (!isWebGLActive) return null;

  return (
    <canvas
      ref={setCanvasEl}
      data-testid="shelf-webgl-canvas"
      data-renderer="webgl2"
      data-theme={themeId}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-x-0 z-10 w-full ${
        pixelatedCanvas ? 'theme-pixel-canvas' : ''
      }`.trim()}
    />
  );
};

export function useShelfWebGL(): ShelfWebGLContextValue {
  return useContext(ShelfWebGLContext);
}
