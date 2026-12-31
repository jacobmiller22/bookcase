import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  BookshelfToggleButton,
  BookshelfToggleIcon,
} from '../BookshelfToggleIcon';

describe('BookshelfToggleIcon', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders four book spines and reflects closed/open state', () => {
    const { rerender } = render(<BookshelfToggleIcon isOpen={false} />);

    const icon = screen.getByTestId('bookshelf-toggle-icon');
    expect(icon.getAttribute('data-bookshelf-toggle')).toBe('closed');
    expect(screen.getByTestId('book-spine-1')).toBeTruthy();
    expect(screen.getByTestId('book-spine-2')).toBeTruthy();
    expect(screen.getByTestId('book-spine-3')).toBeTruthy();
    expect(screen.getByTestId('book-spine-4')).toBeTruthy();

    rerender(<BookshelfToggleIcon isOpen={true} />);
    expect(icon.getAttribute('data-bookshelf-toggle')).toBe('open');
    expect(screen.getByTestId('book-spine-1')).toBeTruthy();
    expect(screen.getByTestId('book-spine-2')).toBeTruthy();
    expect(screen.getByTestId('book-spine-3')).toBeTruthy();
    expect(screen.getByTestId('book-spine-4')).toBeTruthy();
  });

  it('toggles accessible button state and invokes onToggle', () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <BookshelfToggleButton isOpen={false} onToggle={onToggle} />,
    );

    const button = screen.getByTestId('sidebar-toggle-button');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('Open navigation menu');
    expect(button.getAttribute('data-state')).toBe('closed');

    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(<BookshelfToggleButton isOpen={true} onToggle={onToggle} />);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Close navigation menu');
    expect(button.getAttribute('data-state')).toBe('open');
  });

  it('shows pending request badge when closed and badgeCount > 0, and hides it when open or 0', () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <BookshelfToggleButton isOpen={false} onToggle={onToggle} badgeCount={0} />,
    );

    expect(screen.queryByTestId('sidebar-toggle-badge')).toBeNull();
    expect(
      screen.getByTestId('sidebar-toggle-button').getAttribute('aria-label'),
    ).toBe('Open navigation menu');

    rerender(
      <BookshelfToggleButton isOpen={false} onToggle={onToggle} badgeCount={1} />,
    );
    expect(screen.getByTestId('sidebar-toggle-badge').textContent).toBe('1');
    expect(
      screen.getByTestId('sidebar-toggle-button').getAttribute('aria-label'),
    ).toBe('Open navigation menu (1 pending follow request)');

    rerender(
      <BookshelfToggleButton isOpen={false} onToggle={onToggle} badgeCount={3} />,
    );
    expect(screen.getByTestId('sidebar-toggle-badge').textContent).toBe('3');
    expect(
      screen.getByTestId('sidebar-toggle-button').getAttribute('aria-label'),
    ).toBe('Open navigation menu (3 pending follow requests)');

    rerender(
      <BookshelfToggleButton isOpen={false} onToggle={onToggle} badgeCount={120} />,
    );
    expect(screen.getByTestId('sidebar-toggle-badge').textContent).toBe('99+');

    rerender(
      <BookshelfToggleButton isOpen={true} onToggle={onToggle} badgeCount={3} />,
    );
    expect(screen.queryByTestId('sidebar-toggle-badge')).toBeNull();
    expect(
      screen.getByTestId('sidebar-toggle-button').getAttribute('aria-label'),
    ).toBe('Close navigation menu');
  });
});
