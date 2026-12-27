import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { useSwipeToOpenSidebar } from '../useSidebarSwipeGesture';

interface HarnessProps {
  isOpen?: boolean;
  disabled?: boolean;
  onOpen: () => void;
  onDragOffsetChange: (offsetX: number | null) => void;
}

const SwipeHarness: React.FC<HarnessProps> = ({
  isOpen = false,
  disabled = false,
  onOpen,
  onDragOffsetChange,
}) => {
  const handlers = useSwipeToOpenSidebar({
    isOpen,
    disabled,
    onOpen,
    onDragOffsetChange,
  });

  return (
    <div data-testid="swipe-surface" {...handlers}>
      <input data-testid="swipe-input" />
      <div data-horizontal-scroll="true">
        <button type="button" data-testid="swipe-carousel-item">
          Item
        </button>
      </div>
    </div>
  );
};

describe('useSwipeToOpenSidebar', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('opens sidebar and reports drag offsets when swiping right >= 56px', () => {
    const onOpen = vi.fn();
    const onDragOffsetChange = vi.fn();

    render(
      <SwipeHarness onOpen={onOpen} onDragOffsetChange={onDragOffsetChange} />,
    );

    const surface = screen.getByTestId('swipe-surface');
    fireEvent.touchStart(surface, { touches: [{ clientX: 20, clientY: 200 }] });
    fireEvent.touchMove(surface, { touches: [{ clientX: 60, clientY: 202 }] });
    fireEvent.touchMove(surface, { touches: [{ clientX: 110, clientY: 204 }] });
    fireEvent.touchEnd(surface);

    expect(onDragOffsetChange).toHaveBeenCalledWith(40);
    expect(onDragOffsetChange).toHaveBeenCalledWith(90);
    expect(onDragOffsetChange).toHaveBeenLastCalledWith(null);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('snaps back without opening on a slow short right swipe (< 56px)', () => {
    let now = 1000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);

    const onOpen = vi.fn();
    const onDragOffsetChange = vi.fn();

    render(
      <SwipeHarness onOpen={onOpen} onDragOffsetChange={onDragOffsetChange} />,
    );

    const surface = screen.getByTestId('swipe-surface');
    fireEvent.touchStart(surface, { touches: [{ clientX: 20, clientY: 200 }] });
    now = 1500;
    fireEvent.touchMove(surface, { touches: [{ clientX: 50, clientY: 200 }] });
    fireEvent.touchEnd(surface);

    expect(onDragOffsetChange).toHaveBeenCalledWith(30);
    expect(onDragOffsetChange).toHaveBeenLastCalledWith(null);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('ignores vertical scroll gestures', () => {
    const onOpen = vi.fn();
    const onDragOffsetChange = vi.fn();

    render(
      <SwipeHarness onOpen={onOpen} onDragOffsetChange={onDragOffsetChange} />,
    );

    const surface = screen.getByTestId('swipe-surface');
    fireEvent.touchStart(surface, { touches: [{ clientX: 50, clientY: 100 }] });
    fireEvent.touchMove(surface, { touches: [{ clientX: 55, clientY: 180 }] });
    fireEvent.touchMove(surface, { touches: [{ clientX: 140, clientY: 220 }] });
    fireEvent.touchEnd(surface);

    expect(onDragOffsetChange).not.toHaveBeenCalledWith(expect.any(Number));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('ignores swipes when disabled or starting inside an input', () => {
    const onOpen = vi.fn();
    const onDragOffsetChange = vi.fn();

    const { rerender } = render(
      <SwipeHarness
        disabled={true}
        onOpen={onOpen}
        onDragOffsetChange={onDragOffsetChange}
      />,
    );

    const surface = screen.getByTestId('swipe-surface');
    fireEvent.touchStart(surface, { touches: [{ clientX: 20, clientY: 200 }] });
    fireEvent.touchMove(surface, { touches: [{ clientX: 120, clientY: 200 }] });
    fireEvent.touchEnd(surface);
    expect(onOpen).not.toHaveBeenCalled();

    rerender(
      <SwipeHarness
        disabled={false}
        onOpen={onOpen}
        onDragOffsetChange={onDragOffsetChange}
      />,
    );

    const input = screen.getByTestId('swipe-input');
    fireEvent.touchStart(input, { touches: [{ clientX: 20, clientY: 200 }] });
    fireEvent.touchMove(input, { touches: [{ clientX: 120, clientY: 200 }] });
    fireEvent.touchEnd(input);
    expect(onOpen).not.toHaveBeenCalled();

    const carouselItem = screen.getByTestId('swipe-carousel-item');
    fireEvent.touchStart(carouselItem, { touches: [{ clientX: 20, clientY: 200 }] });
    fireEvent.touchMove(carouselItem, { touches: [{ clientX: 120, clientY: 200 }] });
    fireEvent.touchEnd(carouselItem);
    expect(onDragOffsetChange).not.toHaveBeenCalledWith(expect.any(Number));
    expect(onOpen).not.toHaveBeenCalled();
  });
});
