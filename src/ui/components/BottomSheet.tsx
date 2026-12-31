import React, { useEffect, useId, useRef } from 'react';
import { Minus, X } from 'lucide-react';
import { useBodyScrollLock } from '../utils/bodyScrollLock';
import { useFocusTrap } from '../utils/useFocusTrap';

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  testId?: string;
  closeIcon?: 'x' | 'minus';
  dismissible?: boolean;
}

function findScrollableAncestor(
  target: EventTarget | null,
  boundary: HTMLElement,
): HTMLElement | null {
  if (!(target instanceof Node)) {
    return null;
  }

  let current: HTMLElement | null =
    target instanceof HTMLElement ? target : target.parentElement;

  while (current) {
    if (current.scrollHeight > current.clientHeight) {
      if (current === boundary) {
        return current;
      }
      const overflowY = window.getComputedStyle(current).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll') {
        return current;
      }
    }
    if (current === boundary) {
      break;
    }
    current = current.parentElement;
  }

  return null;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  children,
  testId,
  closeIcon = 'x',
  dismissible = true,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useBodyScrollLock(isOpen);
  useFocusTrap(isOpen, dialogRef);

  useEffect(() => {
    if (!isOpen || !dismissible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, dismissible, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    let lastTouch: { x: number; y: number } | null = null;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        lastTouch = null;
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;
      lastTouch = { x: touch.clientX, y: touch.clientY };
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !lastTouch) {
        return;
      }
      if (e.target instanceof Element && e.target.closest('input[type="range"]')) {
        return;
      }
      const touch = e.touches[0];
      if (!touch) return;

      const dx = touch.clientX - lastTouch.x;
      const dy = touch.clientY - lastTouch.y;
      lastTouch = { x: touch.clientX, y: touch.clientY };

      if (dx === 0 && dy === 0) {
        return;
      }

      const scrollContainer = scrollContainerRef.current;
      if (
        !scrollContainer ||
        !(e.target instanceof Node) ||
        !scrollContainer.contains(e.target)
      ) {
        if (e.cancelable) {
          e.preventDefault();
        }
        return;
      }

      if (Math.abs(dx) > Math.abs(dy)) {
        return;
      }

      const scrollable = findScrollableAncestor(e.target, scrollContainer);
      if (!scrollable) {
        if (e.cancelable) {
          e.preventDefault();
        }
        return;
      }

      const atTop = scrollable.scrollTop <= 0;
      const atBottom =
        Math.ceil(scrollable.scrollTop + scrollable.clientHeight) >=
        scrollable.scrollHeight;

      if ((dy > 0 && atTop) || (dy < 0 && atBottom)) {
        if (e.cancelable) {
          e.preventDefault();
        }
      }
    };

    const clearTouch = () => {
      lastTouch = null;
    };

    dialog.addEventListener('touchstart', handleTouchStart, { passive: true });
    dialog.addEventListener('touchmove', handleTouchMove, { passive: false });
    dialog.addEventListener('touchend', clearTouch, { passive: true });
    dialog.addEventListener('touchcancel', clearTouch, { passive: true });

    return () => {
      dialog.removeEventListener('touchstart', handleTouchStart);
      dialog.removeEventListener('touchmove', handleTouchMove);
      dialog.removeEventListener('touchend', clearTouch);
      dialog.removeEventListener('touchcancel', clearTouch);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-end justify-center overscroll-none focus:outline-none"
      onClick={(e) => {
        if (dismissible && e.target === e.currentTarget) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid={testId}
    >
      <div
        className="absolute inset-0 bg-[var(--theme-bg-backdrop)] backdrop-blur-[1px] touch-none"
        onClick={dismissible ? onClose : undefined}
        aria-hidden="true"
        data-testid={testId ? `${testId}-backdrop` : 'sheet-backdrop'}
      />
      <div
        className="theme-sheet relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-2xl overscroll-contain"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--theme-border-subtle)] px-4 py-3 touch-none">
          <h2
            id={titleId}
            className="type-title text-[var(--theme-text-primary)]"
          >
            {title}
          </h2>
          {dismissible && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              data-testid={testId ? `${testId}-close` : 'sheet-close'}
              data-close-icon={closeIcon}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--theme-radius-button)] text-[var(--theme-text-secondary)] hover:bg-[var(--theme-bg-elevated)] hover:text-[var(--theme-text-primary)] active:bg-[var(--theme-bg-panel-muted)]"
            >
              {closeIcon === 'minus' ? (
                <Minus className="h-5 w-5" />
              ) : (
                <X className="h-5 w-5" />
              )}
            </button>
          )}
        </div>
        <div
          ref={scrollContainerRef}
          data-testid={testId ? `${testId}-content` : 'sheet-content'}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
        >
          {children}
        </div>
      </div>
    </div>
  );
};
