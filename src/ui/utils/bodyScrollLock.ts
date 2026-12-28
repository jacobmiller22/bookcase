import { useLayoutEffect } from 'react';

interface SavedScrollLockState {
  readonly scrollX: number;
  readonly scrollY: number;
  readonly htmlOverflow: string;
  readonly htmlOverscrollBehavior: string;
  readonly bodyPosition: string;
  readonly bodyTop: string;
  readonly bodyLeft: string;
  readonly bodyRight: string;
  readonly bodyWidth: string;
  readonly bodyOverflow: string;
  readonly bodyOverscrollBehavior: string;
  readonly bodyPaddingRight: string;
}

let lockCount = 0;
let savedState: SavedScrollLockState | null = null;

export function acquireBodyScrollLock(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined;
  }

  const html = document.documentElement;
  const body = document.body;

  if (lockCount === 0) {
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const scrollbarWidth = Math.max(0, window.innerWidth - html.clientWidth);

    savedState = {
      scrollX,
      scrollY,
      htmlOverflow: html.style.overflow,
      htmlOverscrollBehavior: html.style.overscrollBehavior,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
      bodyOverflow: body.style.overflow,
      bodyOverscrollBehavior: body.style.overscrollBehavior,
      bodyPaddingRight: body.style.paddingRight,
    };

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';

    body.style.position = 'fixed';
    body.style.top = scrollY === 0 ? '0px' : `-${scrollY}px`;
    body.style.left = scrollX === 0 ? '0px' : `-${scrollX}px`;
    body.style.right = '0px';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';

    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth}px`;
    }
  }

  lockCount += 1;
  let released = false;

  return () => {
    if (released) {
      return;
    }
    released = true;

    lockCount = Math.max(0, lockCount - 1);
    if (lockCount !== 0 || !savedState) {
      return;
    }

    const state = savedState;
    savedState = null;

    html.style.overflow = state.htmlOverflow;
    html.style.overscrollBehavior = state.htmlOverscrollBehavior;

    body.style.position = state.bodyPosition;
    body.style.top = state.bodyTop;
    body.style.left = state.bodyLeft;
    body.style.right = state.bodyRight;
    body.style.width = state.bodyWidth;
    body.style.overflow = state.bodyOverflow;
    body.style.overscrollBehavior = state.bodyOverscrollBehavior;
    body.style.paddingRight = state.bodyPaddingRight;

    if (state.scrollX !== 0 || state.scrollY !== 0) {
      window.scrollTo(state.scrollX, state.scrollY);
    }
  };
}

export function useBodyScrollLock(locked: boolean): void {
  useLayoutEffect(() => {
    if (!locked) {
      return;
    }
    return acquireBodyScrollLock();
  }, [locked]);
}
