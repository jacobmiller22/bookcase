import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useThemeId } from '../../composition/AppContext';
import type { ThemeId } from '../../domain/themes';
import type { HeroBookRenderer } from '../webgl/HeroBookRenderer';
import {
  isWebGL2Supported,
  prefersReducedMotion,
} from '../webgl/webglSupport';
import { BookCoverPoster } from './BookCoverPoster';
import {
  computeBookSpineDepth,
  computeHeroBookDimensions,
  formatSpineAuthor,
  useBook3DPalette,
  useCoverAspectRatio,
} from './book3dAppearance';
import {
  BOOK_3D_POSE_ANGLES,
  type Book3DPose,
  type Book3DPhysicsState,
  DEFAULT_BOOK_3D_SNAP_POSES,
  DRAG_DEG_PER_PX,
  type PointerAngleSample,
  classifyPoseFromAngle,
  computeReleaseVelocity,
  createSpringPhysicsAnimation,
  createSwipePhysicsAnimation,
  nearestEquivalentAngle,
  normalizeAngle360,
  recordPointerSample,
  stepBook3DPhysics,
} from './book3dPhysics';
import { useResolvedCoverUrl } from './useResolvedCoverUrl';

export {
  BOOK_3D_POSE_ANGLES,
  type Book3DPose,
  DEFAULT_BOOK_3D_SNAP_POSES,
  classifyPoseFromAngle,
  nearestEquivalentAngle,
  normalizeAngle360,
};

const POSE_CYCLE: readonly Book3DPose[] = ['angled', 'spine', 'back', 'pages'];

const CANVAS_OVERHANG_PX = 24;

function stepPose(currentPose: Book3DPose, direction: 1 | -1): Book3DPose {
  const normalized = currentPose === 'cover' ? 'angled' : currentPose;
  const idx = POSE_CYCLE.indexOf(normalized);
  const nextIdx = (idx + direction + POSE_CYCLE.length) % POSE_CYCLE.length;
  return POSE_CYCLE[nextIdx] ?? 'angled';
}

export interface Book3DProps {
  readonly coverUrl: string | null;
  readonly title: string;
  readonly authors: readonly string[];
  readonly pageCount?: number | null;
  readonly publishedYear?: number | null;
  readonly width?: number;
  readonly height?: number;
  readonly pose?: Book3DPose;
  readonly defaultPose?: Book3DPose;
  readonly rotationY?: number;
  readonly interactive?: boolean;
  readonly disableTransition?: boolean;
  readonly hideShadow?: boolean;
  readonly showBookmarkRibbon?: boolean;
  readonly snapPoses?: readonly Book3DPose[];
  readonly onPoseChange?: (pose: Book3DPose) => void;
  readonly onRotationChange?: (angle: number) => void;
  readonly tone?: 'dark' | 'light';
  readonly themeId?: ThemeId;
  readonly className?: string;
  readonly testId?: string;
}

interface PointerDragState {
  readonly pointerId: number;
  readonly startX: number;
  readonly startAngle: number;
  didDrag: boolean;
  samples: PointerAngleSample[];
}

export const Book3D: React.FC<Book3DProps> = ({
  coverUrl,
  title,
  authors,
  pageCount,
  publishedYear,
  width = 144,
  height,
  pose,
  defaultPose = 'angled',
  rotationY,
  interactive = false,
  disableTransition = false,
  hideShadow = false,
  showBookmarkRibbon = false,
  snapPoses = DEFAULT_BOOK_3D_SNAP_POSES,
  onPoseChange,
  onRotationChange,
  tone = 'dark',
  themeId,
  className = '',
  testId = 'book-3d',
}) => {
  const contextThemeId = useThemeId();
  const activeThemeId = themeId ?? contextThemeId;
  const isPixelTheme = activeThemeId === 'pixel-rpg';
  const [internalPose, setInternalPose] = useState<Book3DPose>(defaultPose);
  const effectivePose = pose ?? internalPose;
  const [lastSyncedPose, setLastSyncedPose] =
    useState<Book3DPose>(effectivePose);
  const [angle, setAngle] = useState<number>(
    () => rotationY ?? BOOK_3D_POSE_ANGLES[effectivePose],
  );
  const [isDragging, setIsDragging] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [webglSupported] = useState<boolean>(() => isWebGL2Supported());
  const [webglActive, setWebglActive] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<HeroBookRenderer | null>(null);
  const dragRef = useRef<PointerDragState | null>(null);
  const angleRef = useRef<number>(angle);
  const physicsRef = useRef<Book3DPhysicsState | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);

  if (pose !== undefined && pose !== lastSyncedPose) {
    setLastSyncedPose(pose);
    const nextAngle = nearestEquivalentAngle(
      angleRef.current,
      BOOK_3D_POSE_ANGLES[pose],
    );
    angleRef.current = nextAngle;
    setAngle(nextAngle);
  }

  useEffect(() => {
    if (!webglActive) {
      angleRef.current = angle;
    }
  }, [angle, webglActive]);

  const setAnimatingDom = useCallback((animating: boolean) => {
    const value = animating ? 'true' : 'false';
    rootRef.current?.setAttribute('data-animating', value);
    bodyRef.current?.setAttribute('data-animating', value);
  }, []);

  const stopAnimation = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    physicsRef.current = null;
    setAnimatingDom(false);
    setIsAnimating(false);
  }, [setAnimatingDom]);

  useEffect(() => stopAnimation, [stopAnimation]);

  const currentAngle =
    rotationY !== undefined ? (isDragging ? angle : rotationY) : angle;

  const rad = (currentAngle * Math.PI) / 180;
  const edgeFactor = Math.abs(Math.sin(rad));
  const tiltX = Math.max(0, 2.5 * (1 - edgeFactor));

  const { resolvedUrl } = useResolvedCoverUrl(coverUrl);
  const coverAspectRatio = useCoverAspectRatio(
    height === undefined ? resolvedUrl : null,
  );
  const heroDims =
    height === undefined
      ? computeHeroBookDimensions(width, coverAspectRatio)
      : { width, height };
  const W = heroDims.width;
  const H = heroDims.height;
  const D = computeBookSpineDepth(pageCount, width, title);
  const pageD = Math.max(8, D - 4);

  const palette = useBook3DPalette(resolvedUrl, title);
  const spineAuthor = formatSpineAuthor(authors);

  const latestPropsRef = useRef({
    W,
    H,
    D,
    tone,
    title,
    authors,
    pageCount,
    publishedYear,
    resolvedUrl,
    palette,
    hideShadow,
    showBookmarkRibbon,
    rotationY,
    activeThemeId,
  });
  latestPropsRef.current = {
    W,
    H,
    D,
    tone,
    title,
    authors,
    pageCount,
    publishedYear,
    resolvedUrl,
    palette,
    hideShadow,
    showBookmarkRibbon,
    rotationY,
    activeThemeId,
  };

  const applyLiveAngle = useCallback(
    (nextAngle: number) => {
      angleRef.current = nextAngle;
      const normalized = Math.round(normalizeAngle360(nextAngle)) % 360;
      rootRef.current?.setAttribute('data-rotation-y', String(normalized));

      const renderer = rendererRef.current;
      if (renderer) {
        const nextRad = (nextAngle * Math.PI) / 180;
        const nextEdge = Math.abs(Math.sin(nextRad));
        const nextTiltX = Math.max(0, 2.5 * (1 - nextEdge));
        renderer.setRotation(nextAngle, nextTiltX);
      } else {
        setAngle(nextAngle);
      }
    },
    [],
  );

  useEffect(() => {
    if (!webglSupported) return;
    let cancelled = false;

    void import('../webgl/HeroBookRenderer')
      .then(({ HeroBookRenderer: RendererClass }) => {
        if (cancelled || !canvasRef.current) return;
        const props = latestPropsRef.current;
        const instance = new RendererClass(canvasRef.current, {
          width: props.W,
          height: props.H,
          depth: props.D,
          overhangPx: CANVAS_OVERHANG_PX,
          tone: props.tone,
          title: props.title,
          authors: props.authors,
          pageCount: props.pageCount,
          publishedYear: props.publishedYear,
          coverUrl: props.resolvedUrl,
          palette: props.palette,
          hideShadow: props.hideShadow,
          showBookmarkRibbon: props.showBookmarkRibbon,
          themeId: props.activeThemeId,
          onContextLost: () => {
            if (!cancelled) {
              setWebglActive(false);
            }
          },
        });
        rendererRef.current = instance;
        const liveAngle =
          props.rotationY !== undefined ? props.rotationY : angleRef.current;
        const liveRad = (liveAngle * Math.PI) / 180;
        const liveEdge = Math.abs(Math.sin(liveRad));
        const liveTiltX = Math.max(0, 2.5 * (1 - liveEdge));
        instance.setRotation(liveAngle, liveTiltX);
        setWebglActive(true);
      })
      .catch(() => {
        if (!cancelled) {
          setWebglActive(false);
        }
      });

    return () => {
      cancelled = true;
      if (rendererRef.current) {
        rendererRef.current.dispose();
        rendererRef.current = null;
      }
      setWebglActive(false);
    };
  }, [webglSupported]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!webglActive || !renderer) return;
    renderer.updateBook({
      width: W,
      height: H,
      depth: D,
      tone,
      title,
      authors,
      pageCount,
      publishedYear,
      coverUrl: resolvedUrl,
      palette,
      hideShadow,
      showBookmarkRibbon,
      themeId: activeThemeId,
    });
  }, [
    webglActive,
    W,
    H,
    D,
    activeThemeId,
    tone,
    title,
    authors,
    pageCount,
    publishedYear,
    resolvedUrl,
    palette,
    hideShadow,
    showBookmarkRibbon,
  ]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!webglActive || !renderer) return;
    const targetAngle =
      rotationY !== undefined ? (isDragging ? angleRef.current : rotationY) : angleRef.current;
    const targetRad = (targetAngle * Math.PI) / 180;
    const targetEdge = Math.abs(Math.sin(targetRad));
    const targetTiltX = Math.max(0, 2.5 * (1 - targetEdge));
    renderer.setRotation(targetAngle, targetTiltX);
    rootRef.current?.setAttribute(
      'data-rotation-y',
      String(Math.round(normalizeAngle360(targetAngle)) % 360),
    );
  }, [webglActive, rotationY, pose, isDragging]);

  const spineTitleSize = D <= 22 ? 9 : D <= 30 ? 10.5 : 12;
  const spineAuthorSize = D <= 22 ? 7.5 : 8.5;
  const isCompact = W <= 104;
  const isLightTone = tone === 'light';

  const startPhysicsAnimation = (nextState: Book3DPhysicsState) => {
    setLastSyncedPose(nextState.targetPose);
    if (pose === undefined) {
      setInternalPose(nextState.targetPose);
    }
    onPoseChange?.(nextState.targetPose);

    if (rotationY !== undefined || prefersReducedMotion() || nextState.done) {
      stopAnimation();
      applyLiveAngle(nextState.targetAngle);
      onRotationChange?.(normalizeAngle360(nextState.targetAngle));
      return;
    }

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    physicsRef.current = nextState;
    setAnimatingDom(true);
    setIsAnimating(true);
    lastFrameMsRef.current = performance.now();

    const tick = (nowMs: number) => {
      const current = physicsRef.current;
      if (!current) return;

      const dtSec = (nowMs - lastFrameMsRef.current) / 1000;
      lastFrameMsRef.current = nowMs;

      const stepped = stepBook3DPhysics(current, dtSec);
      physicsRef.current = stepped;
      applyLiveAngle(stepped.angle);
      onRotationChange?.(normalizeAngle360(stepped.angle));

      if (stepped.done) {
        physicsRef.current = null;
        rafIdRef.current = null;
        setAnimatingDom(false);
        setIsAnimating(false);
        if (!rendererRef.current) {
          setAngle(stepped.angle);
        }
        return;
      }

      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
  };

  const rotateToPose = (nextPose: Book3DPose) => {
    const liveAngle = rotationY !== undefined ? rotationY : angleRef.current;
    const nextAngle = nearestEquivalentAngle(
      liveAngle,
      BOOK_3D_POSE_ANGLES[nextPose],
    );
    startPhysicsAnimation(
      createSpringPhysicsAnimation(liveAngle, 0, nextPose, nextAngle),
    );
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const liveAngle = rotationY !== undefined ? rotationY : angleRef.current;
    stopAnimation();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startAngle: liveAngle,
      didDrag: false,
      samples: [{ angle: liveAngle, timeMs: performance.now() }],
    };
    if (typeof e.currentTarget.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore pointer capture errors in synthetic/test environments.
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!interactive || !state || state.pointerId !== e.pointerId) return;

    const dx = e.clientX - state.startX;
    if (!state.didDrag && Math.abs(dx) >= 6) {
      state.didDrag = true;
      setIsDragging(true);
    }
    if (state.didDrag) {
      const nextAngle = state.startAngle + dx * DRAG_DEG_PER_PX;
      state.samples = recordPointerSample(
        state.samples,
        nextAngle,
        performance.now(),
      );
      applyLiveAngle(nextAngle);
      onRotationChange?.(normalizeAngle360(nextAngle));
    }
  };

  const finishPointer = (
    e: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const state = dragRef.current;
    if (!interactive || !state || state.pointerId !== e.pointerId) return;
    dragRef.current = null;

    if (typeof e.currentTarget.releasePointerCapture === 'function') {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors when capture was not active.
      }
    }

    setIsDragging(false);

    if (cancelled) {
      applyLiveAngle(state.startAngle);
      return;
    }

    if (state.didDrag) {
      const now = performance.now();
      const dx = e.clientX - state.startX;
      const finalDragAngle = state.startAngle + dx * DRAG_DEG_PER_PX;
      const lastSample = state.samples[state.samples.length - 1];
      const samples =
        lastSample && finalDragAngle === lastSample.angle
          ? state.samples
          : recordPointerSample(state.samples, finalDragAngle, now);
      const releaseVelocity = computeReleaseVelocity(samples, now);
      startPhysicsAnimation(
        createSwipePhysicsAnimation(finalDragAngle, releaseVelocity, snapPoses),
      );
    } else {
      rotateToPose(stepPose(effectivePose, 1));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!interactive) return;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
      e.preventDefault();
      rotateToPose(stepPose(effectivePose, 1));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      rotateToPose(stepPose(effectivePose, -1));
    }
  };

  const shadowWidth = Math.round(
    W * (1 - edgeFactor) + Math.max(D * 1.4, 34) * edgeFactor,
  );
  const sheenOpacity = 0.06 + 0.16 * Math.abs(Math.cos(rad));
  const normalizedRotY = Math.round(normalizeAngle360(currentAngle)) % 360;

  return (
    <div
      ref={rootRef}
      data-testid={testId}
      data-pose={effectivePose}
      data-rotation-y={normalizedRotY}
      data-animating={isAnimating || disableTransition ? 'true' : 'false'}
      data-cover-src={resolvedUrl ?? ''}
      data-renderer={webglActive ? 'webgl2' : 'css'}
      data-theme={activeThemeId}
      data-palette-source={palette.source}
      data-spine-depth={D}
      data-interactive={interactive ? 'true' : undefined}
      data-horizontal-scroll={interactive ? 'true' : undefined}
      draggable={false}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={
        interactive
          ? `Rotate "${title}" 360 degrees (currently ${effectivePose} view)`
          : undefined
      }
      onDragStart={interactive ? (e) => e.preventDefault() : undefined}
      onPointerDown={interactive ? handlePointerDown : undefined}
      onPointerMove={interactive ? handlePointerMove : undefined}
      onPointerUp={interactive ? (e) => finishPointer(e, false) : undefined}
      onPointerCancel={interactive ? (e) => finishPointer(e, true) : undefined}
      onKeyDown={interactive ? handleKeyDown : undefined}
      style={{
        width: W,
        height: H,
        touchAction: interactive ? 'pan-y' : undefined,
      }}
      className={`book-3d-stage relative select-none ${
        interactive
          ? `cursor-grab rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-4 active:cursor-grabbing ${
              isLightTone
                ? 'focus-visible:ring-slate-900/40 focus-visible:ring-offset-white'
                : 'focus-visible:ring-white/60 focus-visible:ring-offset-slate-950'
            }`
          : ''
      } ${className}`.trim()}
    >
      {/* WebGL2 Canvas (lazy-loaded when supported) */}
      {webglSupported && (
        <canvas
          ref={canvasRef}
          data-testid={`${testId}-canvas`}
          data-renderer="webgl2"
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: `-${CANVAS_OVERHANG_PX}px`,
            width: W + CANVAS_OVERHANG_PX * 2,
            height: H + CANVAS_OVERHANG_PX * 2,
          }}
          className="pointer-events-none block"
        />
      )}

      {webglActive ? (
        <>
          <div
            ref={bodyRef}
            data-dragging={isDragging ? 'true' : 'false'}
            data-animating={isAnimating || disableTransition ? 'true' : 'false'}
            className="book-3d-body sr-only"
            aria-hidden="true"
          />
          {showBookmarkRibbon && (
            <span
              aria-hidden="true"
              data-testid="book-3d-bookmark-ribbon"
              className="sr-only"
            />
          )}
        </>
      ) : (
        <>
          {/* Ambient Ground Shadow */}
          {!hideShadow && (
            <div
              aria-hidden="true"
              style={{
                width: shadowWidth,
                height: 18,
                left: '50%',
                transform: 'translateX(-50%)',
                opacity: 0.52 - edgeFactor * 0.12,
              }}
              className={`pointer-events-none absolute -bottom-3 ${
                isPixelTheme ? 'rounded-none' : 'rounded-full blur-md'
              } ${
                isDragging || isAnimating || disableTransition
                  ? 'transition-none'
                  : 'transition-all duration-500'
              } ${
                isPixelTheme
                  ? 'bg-[#110b1b]/75'
                  : isLightTone
                    ? 'bg-slate-900/30'
                    : 'bg-black/70'
              }`}
            />
          )}

          {/* 3D Pivot Body */}
          <div
            ref={bodyRef}
            data-dragging={isDragging ? 'true' : 'false'}
            data-animating={isAnimating || disableTransition ? 'true' : 'false'}
            style={{
              width: W,
              height: H,
              transform: `translateZ(${-D / 2}px) rotateY(${currentAngle}deg) rotateX(${tiltX}deg)`,
            }}
            className={`book-3d-body relative ${interactive ? 'pointer-events-none' : ''}`.trim()}
          >
        {showBookmarkRibbon && (
          <div
            aria-hidden="true"
            data-testid="book-3d-bookmark-ribbon"
            style={{
              width: 9,
              height: 13,
              left: Math.max(8, Math.round(W * 0.18)),
              top: -9,
              transform: 'translateZ(0px)',
              clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%)',
            }}
            className={`pointer-events-none absolute shadow-xs ${
              isPixelTheme
                ? 'rounded-none border-b border-amber-100/70 bg-gradient-to-b from-amber-300 to-amber-500'
                : 'rounded-t-[2px] border-b border-amber-200/35 bg-gradient-to-b from-rose-700 to-rose-900'
            }`}
          />
        )}
        {/* 1. Front Cover */}
        <div
          style={{
            width: W,
            height: H,
            transform: `translateZ(${D / 2}px)`,
          }}
          className={`book-3d-face absolute left-0 top-0 overflow-hidden shadow-xl ring-inset ${
            isPixelTheme
              ? 'rounded-none ring-2 ring-[#f5c443]/60'
              : `rounded-l-[1.5px] rounded-r-[5px] ring-1 ${
                  isLightTone ? 'ring-black/10' : 'ring-white/15'
                }`
          }`}
        >
          <BookCoverPoster
            coverUrl={coverUrl}
            title={title}
            authors={authors}
            tone={tone}
            themeId={activeThemeId}
          />

          {/* French groove / binding crease */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-[10px]"
            style={{
              background:
                'linear-gradient(90deg, rgba(0,0,0,0.42) 0%, rgba(255,255,255,0.22) 28%, rgba(0,0,0,0.22) 55%, rgba(255,255,255,0.08) 78%, rgba(0,0,0,0) 100%)',
            }}
          />

          {/* Specular sheen */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: `linear-gradient(115deg, rgba(255,255,255,${sheenOpacity.toFixed(3)}) 0%, rgba(255,255,255,0.04) 36%, rgba(0,0,0,0.14) 100%)`,
            }}
          />
        </div>

        {/* 2. Spine Face */}
        <div
          data-testid="book-3d-spine"
          style={{
            width: D,
            height: H,
            left: 0,
            top: 0,
            transform: `translateX(${-D / 2}px) rotateY(-90deg)`,
            backgroundColor: palette.spineBg,
          }}
          className={`book-3d-face absolute overflow-hidden transition-colors duration-300 ${
            isPixelTheme ? 'rounded-none border-x border-[#f5c443]/35' : 'rounded-[1.5px]'
          }`}
        >
          {/* Cylindrical lighting */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, rgba(0,0,0,0.34) 0%, rgba(255,255,255,0.16) 18%, rgba(255,255,255,0.02) 52%, rgba(0,0,0,0.08) 82%, rgba(0,0,0,0.32) 100%)',
            }}
          />

          {/* Top & Bottom decorative bands */}
          <div
            aria-hidden="true"
            style={{ backgroundColor: palette.spineAccent }}
            className="pointer-events-none absolute inset-x-0 top-1.5 h-[2px] opacity-80"
          />
          <div
            aria-hidden="true"
            style={{ backgroundColor: palette.spineAccent }}
            className="pointer-events-none absolute inset-x-0 bottom-1.5 h-[2px] opacity-80"
          />

          {/* Vertical spine typography */}
          <div className="book-3d-spine-text relative flex h-full w-full items-center justify-between px-0.5 py-3">
            <span
              style={{
                color: palette.spineText,
                fontSize: `${spineTitleSize}px`,
              }}
              className="max-h-[64%] truncate font-bold leading-none tracking-tight"
            >
              {title}
            </span>

            <div className="flex max-h-[32%] items-center gap-1.5">
              {spineAuthor && (
                <span
                  style={{
                    color: palette.spineMuted,
                    fontSize: `${spineAuthorSize}px`,
                  }}
                  className="truncate font-semibold uppercase leading-none tracking-wider"
                >
                  {spineAuthor}
                </span>
              )}
              {publishedYear && H >= 160 && D >= 24 && (
                <span
                  style={{
                    color: palette.spineAccent,
                    fontSize: '7.5px',
                  }}
                  className="shrink-0 font-bold leading-none opacity-90"
                >
                  {publishedYear}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 3. Fore-Edge / Pages (Right side) */}
        <div
          data-testid="book-3d-pages"
          aria-hidden="true"
          style={{
            width: pageD,
            height: H - 4,
            left: 0,
            top: 2,
            transform: `translateX(${W - 2 - pageD / 2}px) rotateY(90deg)`,
            backgroundImage:
              'repeating-linear-gradient(90deg, #f5efe2 0px, #f5efe2 1.5px, #ded5c2 1.5px, #ded5c2 2.5px)',
          }}
          className="book-3d-face absolute shadow-inner"
        />

        {/* 4. Back Cover */}
        <div
          data-testid="book-3d-back"
          style={{
            width: W,
            height: H,
            left: 0,
            top: 0,
            transform: `rotateY(180deg) translateZ(${D / 2}px)`,
            backgroundColor: palette.backCoverBg,
          }}
          className={`book-3d-face absolute flex flex-col justify-between overflow-hidden text-left ring-inset ${
            isCompact ? 'p-2' : 'p-3'
          } ${
            isPixelTheme
              ? 'rounded-none ring-2 ring-[#f5c443]/45'
              : `rounded-l-[5px] rounded-r-[1.5px] ring-1 ${
                  isLightTone ? 'ring-black/10' : 'ring-white/10'
                }`
          }`}
        >
          {/* Subtle matte lighting */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(135deg, rgba(255,255,255,0.09) 0%, rgba(0,0,0,0.22) 100%)',
            }}
          />

          {/* Right-side binding hinge crease */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-[9px]"
            style={{
              background:
                'linear-gradient(270deg, rgba(0,0,0,0.38) 0%, rgba(255,255,255,0.12) 45%, rgba(0,0,0,0) 100%)',
            }}
          />

          <div className="relative pr-1.5">
            <div
              style={{ backgroundColor: palette.spineAccent }}
              className="h-[2px] w-7 rounded-full opacity-90"
            />
            <p
              style={{ color: palette.spineText }}
              className={`mt-2 line-clamp-2 font-bold leading-snug tracking-tight ${
                isCompact ? 'text-[9.5px]' : 'text-[11px]'
              }`}
            >
              {title}
            </p>
            <p
              style={{ color: palette.spineMuted }}
              className={`mt-0.5 truncate font-medium ${
                isCompact ? 'text-[8px]' : 'text-[9px]'
              }`}
            >
              {authors.length > 0 ? authors.join(', ') : 'Unknown author'}
            </p>
            {(publishedYear || pageCount) && (
              <p
                style={{ color: palette.spineMuted }}
                className="mt-1.5 text-[8px] font-medium opacity-85"
              >
                {[
                  publishedYear ? `${publishedYear}` : null,
                  pageCount ? `${pageCount} pages` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>

          <div className="relative pr-1.5">
            <div className="flex items-center gap-1.5">
              <span
                style={{ backgroundColor: palette.spineAccent }}
                className="h-1.5 w-1.5 rounded-full opacity-80"
              />
              <span
                style={{ color: palette.spineMuted }}
                className="text-[7.5px] font-semibold uppercase tracking-widest opacity-80"
              >
                Bookcase
              </span>
            </div>
          </div>
        </div>

        {/* 5. Top Page Edge */}
        <div
          aria-hidden="true"
          style={{
            width: W - 3,
            height: pageD,
            left: 1,
            top: 0,
            transform: `translateY(${2 - pageD / 2}px) rotateX(90deg)`,
            backgroundImage:
              'repeating-linear-gradient(0deg, #f5efe2 0px, #f5efe2 1.5px, #ded5c2 1.5px, #ded5c2 2.5px)',
          }}
          className="book-3d-face absolute"
        />

        {/* 6. Bottom Page Edge */}
        <div
          aria-hidden="true"
          style={{
            width: W - 3,
            height: pageD,
            left: 1,
            top: 0,
            transform: `translateY(${H - 2 - pageD / 2}px) rotateX(-90deg)`,
            backgroundImage:
              'repeating-linear-gradient(0deg, #e5dcc8 0px, #e5dcc8 1.5px, #cfc4ac 1.5px, #cfc4ac 2.5px)',
          }}
          className="book-3d-face absolute"
        />
          </div>
        </>
      )}
    </div>
  );
};
