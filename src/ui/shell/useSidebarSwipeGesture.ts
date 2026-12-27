import { useCallback, useRef } from 'react';
import type React from 'react';

const AXIS_LOCK_THRESHOLD = 10;
const OPEN_DISTANCE_THRESHOLD = 56;
const OPEN_FLICK_VELOCITY = 0.35;
const OPEN_FLICK_MIN_DISTANCE = 24;

export function getSidebarWidthPx(): number {
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 390;
  return Math.min(viewportWidth * 0.82, 310);
}

interface UseSwipeToOpenSidebarOptions {
  isOpen: boolean;
  disabled?: boolean;
  onOpen: () => void;
  onDragOffsetChange: (offsetX: number | null) => void;
}

interface TouchTrackingState {
  startX: number;
  startY: number;
  startTime: number;
  axis: 'pending' | 'horizontal' | 'vertical';
  latestOffset: number;
}

function shouldIgnoreSwipeTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], [data-horizontal-scroll="true"]',
    ),
  );
}

export function useSwipeToOpenSidebar({
  isOpen,
  disabled = false,
  onOpen,
  onDragOffsetChange,
}: UseSwipeToOpenSidebarOptions) {
  const trackingRef = useRef<TouchTrackingState | null>(null);

  const onTouchStart = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (isOpen || disabled || e.touches.length !== 1) return;
      if (shouldIgnoreSwipeTarget(e.target)) return;

      const touch = e.touches[0];
      if (!touch) return;

      trackingRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        axis: 'pending',
        latestOffset: 0,
      };
    },
    [disabled, isOpen],
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      const state = trackingRef.current;
      const touch = e.touches[0];
      if (!state || !touch) return;

      const dx = touch.clientX - state.startX;
      const dy = touch.clientY - state.startY;

      if (state.axis === 'pending') {
        if (
          Math.abs(dx) < AXIS_LOCK_THRESHOLD &&
          Math.abs(dy) < AXIS_LOCK_THRESHOLD
        ) {
          return;
        }
        if (dx > 0 && dx > Math.abs(dy) * 1.25) {
          state.axis = 'horizontal';
        } else {
          state.axis = 'vertical';
          return;
        }
      }

      if (state.axis !== 'horizontal') return;

      const offset = Math.max(0, Math.min(dx, getSidebarWidthPx()));
      state.latestOffset = offset;
      onDragOffsetChange(offset);
    },
    [onDragOffsetChange],
  );

  const finishTouch = useCallback(
    (cancelled: boolean) => {
      const state = trackingRef.current;
      trackingRef.current = null;
      if (!state) return;

      if (!cancelled && state.axis === 'horizontal') {
        const elapsed = Math.max(1, Date.now() - state.startTime);
        const velocity = state.latestOffset / elapsed;
        const shouldOpen =
          state.latestOffset >= OPEN_DISTANCE_THRESHOLD ||
          (state.latestOffset >= OPEN_FLICK_MIN_DISTANCE &&
            velocity >= OPEN_FLICK_VELOCITY);

        if (shouldOpen) {
          onOpen();
        }
      }

      onDragOffsetChange(null);
    },
    [onDragOffsetChange, onOpen],
  );

  const onTouchEnd = useCallback(() => {
    finishTouch(false);
  }, [finishTouch]);

  const onTouchCancel = useCallback(() => {
    finishTouch(true);
  }, [finishTouch]);

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
  };
}
