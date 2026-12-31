import { useEffect } from 'react';
import type React from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const activeTrapStack: HTMLElement[] = [];

let focusTrackerCount = 0;
let lastFocusedEl: HTMLElement | null = null;
let prevFocusedEl: HTMLElement | null = null;

function handleDocumentFocusIn(event: FocusEvent): void {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return;
  }
  if (target !== lastFocusedEl) {
    prevFocusedEl = lastFocusedEl;
    lastFocusedEl = target;
  }
}

function acquireFocusTracker(): () => void {
  if (typeof document === 'undefined') {
    return () => undefined;
  }

  if (focusTrackerCount === 0) {
    if (document.activeElement instanceof HTMLElement) {
      lastFocusedEl = document.activeElement;
    }
    document.addEventListener('focusin', handleDocumentFocusIn, true);
  }
  focusTrackerCount += 1;

  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    focusTrackerCount = Math.max(0, focusTrackerCount - 1);
    if (focusTrackerCount === 0) {
      document.removeEventListener('focusin', handleDocumentFocusIn, true);
      lastFocusedEl = null;
      prevFocusedEl = null;
    }
  };
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  const focusables: HTMLElement[] = [];

  for (const el of candidates) {
    if (el.hasAttribute('hidden')) {
      continue;
    }
    if (el.closest('[inert]') || el.closest('[aria-hidden="true"]')) {
      continue;
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') {
      continue;
    }
    focusables.push(el);
  }

  return focusables;
}

export function useFocusTrap(
  isOpen: boolean,
  containerRef: React.RefObject<HTMLElement | null>,
): void {
  useEffect(() => acquireFocusTracker(), []);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const activeOnOpen = document.activeElement;
    const returnFocusEl =
      activeOnOpen instanceof HTMLElement && !container.contains(activeOnOpen)
        ? activeOnOpen
        : prevFocusedEl instanceof HTMLElement &&
            prevFocusedEl.isConnected &&
            !container.contains(prevFocusedEl)
          ? prevFocusedEl
          : null;

    activeTrapStack.push(container);

    if (!(activeOnOpen instanceof HTMLElement && container.contains(activeOnOpen))) {
      const focusables = getFocusableElements(container);
      const initialTarget = focusables[0] ?? container;
      initialTarget.focus();
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') {
        return;
      }
      if (activeTrapStack[activeTrapStack.length - 1] !== container) {
        return;
      }

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement;

      if (e.shiftKey) {
        if (!container.contains(active) || active === first || active === container) {
          e.preventDefault();
          last.focus();
        }
      } else if (!container.contains(active) || active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const idx = activeTrapStack.lastIndexOf(container);
      if (idx !== -1) {
        activeTrapStack.splice(idx, 1);
      }

      const activeOnClose = document.activeElement;
      const shouldRestore =
        !activeOnClose ||
        activeOnClose === document.body ||
        activeOnClose === document.documentElement ||
        container.contains(activeOnClose);

      if (
        shouldRestore &&
        returnFocusEl &&
        returnFocusEl.isConnected &&
        !returnFocusEl.closest('[inert]')
      ) {
        returnFocusEl.focus();
      }
    };
  }, [isOpen, containerRef]);
}
