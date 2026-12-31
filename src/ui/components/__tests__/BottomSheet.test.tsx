import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { BottomSheet } from '../BottomSheet';

function setScrollMetrics(
  el: HTMLElement,
  metrics: { scrollTop?: number; clientHeight: number; scrollHeight: number },
) {
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    value: metrics.clientHeight,
  });
  Object.defineProperty(el, 'scrollHeight', {
    configurable: true,
    value: metrics.scrollHeight,
  });
  if (metrics.scrollTop !== undefined) {
    el.scrollTop = metrics.scrollTop;
  }
}

describe('BottomSheet', () => {
  let scrollToSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    scrollToSpy = vi.fn();
    Object.defineProperty(window, 'scrollTo', {
      configurable: true,
      writable: true,
      value: scrollToSpy,
    });
    Object.defineProperty(window, 'scrollX', {
      configurable: true,
      writable: true,
      value: 0,
    });
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      writable: true,
      value: 0,
    });
  });

  afterEach(() => {
    cleanup();
    document.documentElement.style.overflow = '';
    document.documentElement.style.overscrollBehavior = '';
    document.body.style.position = '';
    document.body.style.top = '';
    document.body.style.left = '';
    document.body.style.right = '';
    document.body.style.width = '';
    document.body.style.overflow = '';
    document.body.style.overscrollBehavior = '';
    document.body.style.paddingRight = '';
  });

  it('locks body and html scroll on open and restores scroll position on close', () => {
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      writable: true,
      value: 240,
    });

    const { rerender } = render(
      <BottomSheet isOpen={true} onClose={vi.fn()} title="Test Sheet" testId="test-sheet">
        <div>Body</div>
      </BottomSheet>,
    );

    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(document.documentElement.style.overscrollBehavior).toBe('none');
    expect(document.body.style.position).toBe('fixed');
    expect(document.body.style.top).toBe('-240px');
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.body.style.overscrollBehavior).toBe('none');
    expect(scrollToSpy).not.toHaveBeenCalled();

    rerender(
      <BottomSheet isOpen={false} onClose={vi.fn()} title="Test Sheet" testId="test-sheet">
        <div>Body</div>
      </BottomSheet>,
    );

    expect(document.documentElement.style.overflow).toBe('');
    expect(document.body.style.position).toBe('');
    expect(document.body.style.top).toBe('');
    expect(document.body.style.overflow).toBe('');
    expect(scrollToSpy).toHaveBeenCalledTimes(1);
    expect(scrollToSpy).toHaveBeenCalledWith(0, 240);
  });

  it('reference-counts overlapping locks across multiple open sheets', () => {
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      writable: true,
      value: 180,
    });

    const { rerender } = render(
      <>
        <BottomSheet isOpen={true} onClose={vi.fn()} title="First" testId="first-sheet">
          <div>First</div>
        </BottomSheet>
        <BottomSheet isOpen={true} onClose={vi.fn()} title="Second" testId="second-sheet">
          <div>Second</div>
        </BottomSheet>
      </>,
    );

    expect(document.body.style.position).toBe('fixed');
    expect(document.body.style.top).toBe('-180px');

    // Close first sheet while second remains open -> lock stays active
    rerender(
      <>
        <BottomSheet isOpen={false} onClose={vi.fn()} title="First" testId="first-sheet">
          <div>First</div>
        </BottomSheet>
        <BottomSheet isOpen={true} onClose={vi.fn()} title="Second" testId="second-sheet">
          <div>Second</div>
        </BottomSheet>
      </>,
    );

    expect(document.body.style.position).toBe('fixed');
    expect(document.body.style.top).toBe('-180px');
    expect(scrollToSpy).not.toHaveBeenCalled();

    // Close second sheet -> lock releases and restores original scroll position once
    rerender(
      <>
        <BottomSheet isOpen={false} onClose={vi.fn()} title="First" testId="first-sheet">
          <div>First</div>
        </BottomSheet>
        <BottomSheet isOpen={false} onClose={vi.fn()} title="Second" testId="second-sheet">
          <div>Second</div>
        </BottomSheet>
      </>,
    );

    expect(document.body.style.position).toBe('');
    expect(document.body.style.overflow).toBe('');
    expect(scrollToSpy).toHaveBeenCalledTimes(1);
    expect(scrollToSpy).toHaveBeenCalledWith(0, 180);
  });

  it('prevents touchmove on backdrop, header, non-overflowing body, and scroll boundaries while allowing inner scroll and range sliders', () => {
    render(
      <BottomSheet isOpen={true} onClose={vi.fn()} title="Scrollable" testId="scroll-sheet">
        <div data-testid="inner-item">Item</div>
        <input type="range" min={0} max={100} defaultValue={50} data-testid="inner-range" />
      </BottomSheet>,
    );

    const backdrop = screen.getByTestId('scroll-sheet-backdrop');
    const heading = screen.getByRole('heading', { name: 'Scrollable' });
    const content = screen.getByTestId('scroll-sheet-content');
    const innerItem = screen.getByTestId('inner-item');
    const innerRange = screen.getByTestId('inner-range');

    // 1. Dragging on backdrop is prevented
    fireEvent.touchStart(backdrop, { touches: [{ clientX: 100, clientY: 200 }] });
    const backdropMove = createEvent.touchMove(backdrop, {
      touches: [{ clientX: 100, clientY: 230 }],
      cancelable: true,
    });
    fireEvent(backdrop, backdropMove);
    expect(backdropMove.defaultPrevented).toBe(true);
    fireEvent.touchEnd(backdrop);

    // 2. Dragging on header is prevented
    fireEvent.touchStart(heading, { touches: [{ clientX: 100, clientY: 200 }] });
    const headerMove = createEvent.touchMove(heading, {
      touches: [{ clientX: 100, clientY: 170 }],
      cancelable: true,
    });
    fireEvent(heading, headerMove);
    expect(headerMove.defaultPrevented).toBe(true);
    fireEvent.touchEnd(heading);

    // 3. Non-overflowing sheet body prevents vertical touchmove
    setScrollMetrics(content, { scrollTop: 0, clientHeight: 300, scrollHeight: 300 });
    fireEvent.touchStart(innerItem, { touches: [{ clientX: 100, clientY: 200 }] });
    const nonOverflowMove = createEvent.touchMove(innerItem, {
      touches: [{ clientX: 100, clientY: 160 }],
      cancelable: true,
    });
    fireEvent(innerItem, nonOverflowMove);
    expect(nonOverflowMove.defaultPrevented).toBe(true);
    fireEvent.touchEnd(innerItem);

    // 4. Overflowing sheet body allows vertical scroll when not at boundaries
    setScrollMetrics(content, { scrollTop: 50, clientHeight: 300, scrollHeight: 800 });
    fireEvent.touchStart(innerItem, { touches: [{ clientX: 100, clientY: 200 }] });
    const midScrollMove = createEvent.touchMove(innerItem, {
      touches: [{ clientX: 100, clientY: 160 }],
      cancelable: true,
    });
    fireEvent(innerItem, midScrollMove);
    expect(midScrollMove.defaultPrevented).toBe(false);
    fireEvent.touchEnd(innerItem);

    // 5. Pulling down at top (scrollTop === 0, dy > 0) is prevented
    setScrollMetrics(content, { scrollTop: 0, clientHeight: 300, scrollHeight: 800 });
    fireEvent.touchStart(innerItem, { touches: [{ clientX: 100, clientY: 200 }] });
    const topPullMove = createEvent.touchMove(innerItem, {
      touches: [{ clientX: 100, clientY: 240 }],
      cancelable: true,
    });
    fireEvent(innerItem, topPullMove);
    expect(topPullMove.defaultPrevented).toBe(true);
    fireEvent.touchEnd(innerItem);

    // 6. Pushing up at bottom (scrollTop + clientHeight >= scrollHeight, dy < 0) is prevented
    setScrollMetrics(content, { scrollTop: 500, clientHeight: 300, scrollHeight: 800 });
    fireEvent.touchStart(innerItem, { touches: [{ clientX: 100, clientY: 200 }] });
    const bottomPushMove = createEvent.touchMove(innerItem, {
      touches: [{ clientX: 100, clientY: 160 }],
      cancelable: true,
    });
    fireEvent(innerItem, bottomPushMove);
    expect(bottomPushMove.defaultPrevented).toBe(true);
    fireEvent.touchEnd(innerItem);

    // 7. Horizontal gesture inside body is allowed (e.g. rotating Book3D)
    setScrollMetrics(content, { scrollTop: 0, clientHeight: 300, scrollHeight: 300 });
    fireEvent.touchStart(innerItem, { touches: [{ clientX: 100, clientY: 200 }] });
    const horizontalMove = createEvent.touchMove(innerItem, {
      touches: [{ clientX: 150, clientY: 205 }],
      cancelable: true,
    });
    fireEvent(innerItem, horizontalMove);
    expect(horizontalMove.defaultPrevented).toBe(false);
    fireEvent.touchEnd(innerItem);

    // 8. Range slider dragging is allowed
    fireEvent.touchStart(innerRange, { touches: [{ clientX: 100, clientY: 200 }] });
    const rangeMove = createEvent.touchMove(innerRange, {
      touches: [{ clientX: 140, clientY: 220 }],
      cancelable: true,
    });
    fireEvent(innerRange, rangeMove);
    expect(rangeMove.defaultPrevented).toBe(false);
    fireEvent.touchEnd(innerRange);
  });

  it('invokes onClose on backdrop click and Escape key', () => {
    const onClose = vi.fn();
    render(
      <BottomSheet isOpen={true} onClose={onClose} title="Closable" testId="close-sheet">
        <div>Content</div>
      </BottomSheet>,
    );

    fireEvent.click(screen.getByTestId('close-sheet-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('moves focus inside on open, traps Tab/Shift+Tab, and restores focus to trigger on close', () => {
    function SheetTriggerHarness({ isOpen }: { isOpen: boolean }) {
      return (
        <div>
          <button type="button" data-testid="sheet-trigger">
            Open Sheet
          </button>
          <BottomSheet
            isOpen={isOpen}
            onClose={vi.fn()}
            title="Focus Trap Sheet"
            testId="trap-sheet"
          >
            <button type="button" data-testid="sheet-action">
              Action
            </button>
          </BottomSheet>
        </div>
      );
    }

    const { rerender } = render(<SheetTriggerHarness isOpen={false} />);
    const trigger = screen.getByTestId('sheet-trigger');
    trigger.focus();

    rerender(<SheetTriggerHarness isOpen={true} />);

    const closeBtn = screen.getByTestId('trap-sheet-close');
    const actionBtn = screen.getByTestId('sheet-action');
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(actionBtn);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: false });
    expect(document.activeElement).toBe(closeBtn);

    rerender(<SheetTriggerHarness isOpen={false} />);
    expect(document.activeElement).toBe(trigger);
  });
});
