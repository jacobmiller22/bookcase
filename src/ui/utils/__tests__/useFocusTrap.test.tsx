import { useRef, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useFocusTrap } from '../useFocusTrap';

function TrapHarness({
  initialOpen = false,
  withAutoFocus = false,
  empty = false,
}: {
  initialOpen?: boolean;
  withAutoFocus?: boolean;
  empty?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  const containerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(open, containerRef);

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)} data-testid="open-trigger">
        Open
      </button>
      {open && (
        <div
          ref={containerRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          data-testid="trap-dialog"
        >
          {!empty && (
            <>
              <button type="button" data-testid="first-btn">
                First
              </button>
              {withAutoFocus && (
                <input type="text" autoFocus data-testid="autofocus-input" />
              )}
              <button type="button" onClick={() => setOpen(false)} data-testid="last-btn">
                Close
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

describe('useFocusTrap', () => {
  afterEach(() => {
    cleanup();
  });

  it('moves focus inside on open, wraps Tab/Shift+Tab, and restores focus to trigger on close', () => {
    render(<TrapHarness />);

    const trigger = screen.getByTestId('open-trigger');
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);

    const first = screen.getByTestId('first-btn');
    const last = screen.getByTestId('last-btn');
    expect(document.activeElement).toBe(first);

    // Shift+Tab from first wraps to last
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    // Tab from last wraps to first
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: false });
    expect(document.activeElement).toBe(first);

    // Closing restores focus to trigger
    fireEvent.click(last);
    expect(screen.queryByTestId('trap-dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('preserves autoFocus child and still restores focus to pre-open trigger on close', () => {
    render(<TrapHarness withAutoFocus />);

    const trigger = screen.getByTestId('open-trigger');
    trigger.focus();
    fireEvent.focusIn(trigger);
    fireEvent.click(trigger);

    const input = screen.getByTestId('autofocus-input');
    expect(document.activeElement).toBe(input);

    fireEvent.click(screen.getByTestId('last-btn'));
    expect(document.activeElement).toBe(trigger);
  });

  it('falls back to container focus when no focusable children exist', () => {
    render(<TrapHarness empty />);

    const trigger = screen.getByTestId('open-trigger');
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByTestId('trap-dialog');
    expect(document.activeElement).toBe(dialog);

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(dialog);
  });

  it('only traps Tab in the topmost stacked modal', () => {
    function StackedHarness() {
      const [firstOpen, setFirstOpen] = useState(true);
      const [secondOpen, setSecondOpen] = useState(false);
      const firstRef = useRef<HTMLDivElement | null>(null);
      const secondRef = useRef<HTMLDivElement | null>(null);
      useFocusTrap(firstOpen, firstRef);
      useFocusTrap(secondOpen, secondRef);

      return (
        <div>
          {firstOpen && (
            <div ref={firstRef} tabIndex={-1} data-testid="first-dialog">
              <button
                type="button"
                onClick={() => setSecondOpen(true)}
                data-testid="open-second"
              >
                Open Second
              </button>
              <button
                type="button"
                onClick={() => setFirstOpen(false)}
                data-testid="close-first"
              >
                Close First
              </button>
            </div>
          )}
          {secondOpen && (
            <div ref={secondRef} tabIndex={-1} data-testid="second-dialog">
              <button type="button" data-testid="second-only">
                Second Only
              </button>
              <button
                type="button"
                onClick={() => setSecondOpen(false)}
                data-testid="close-second"
              >
                Close Second
              </button>
            </div>
          )}
        </div>
      );
    }

    render(<StackedHarness />);
    const openSecond = screen.getByTestId('open-second');
    expect(document.activeElement).toBe(openSecond);

    fireEvent.click(openSecond);
    const secondOnly = screen.getByTestId('second-only');
    const closeSecond = screen.getByTestId('close-second');
    expect(document.activeElement).toBe(secondOnly);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(closeSecond);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: false });
    expect(document.activeElement).toBe(secondOnly);

    fireEvent.click(closeSecond);
    expect(document.activeElement).toBe(openSecond);
  });
});
