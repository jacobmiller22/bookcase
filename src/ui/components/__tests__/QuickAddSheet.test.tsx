import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QuickAddSheet } from '../QuickAddSheet';

describe('QuickAddSheet', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders strictly 2 options (Scan Book and Log Reading Progress) with dynamic subtitle', () => {
    const onClose = vi.fn();
    const onSelectScan = vi.fn();
    const onSelectLogProgress = vi.fn();

    const { rerender } = render(
      <QuickAddSheet
        isOpen={true}
        onClose={onClose}
        currentlyReadingCount={0}
        totalBookCount={0}
        onSelectScan={onSelectScan}
        onSelectLogProgress={onSelectLogProgress}
      />,
    );

    const sheet = screen.getByTestId('quick-add-sheet');
    expect(sheet.textContent).toContain('Scan Book');
    expect(sheet.textContent).toContain('Log Reading Progress');
    expect(sheet.textContent).toContain('Update page or % on a book');
    expect(sheet.textContent).not.toContain('New Bookcase');
    expect(sheet.textContent).not.toContain('Add Friend');

    rerender(
      <QuickAddSheet
        isOpen={true}
        onClose={onClose}
        currentlyReadingCount={0}
        totalBookCount={3}
        onSelectScan={onSelectScan}
        onSelectLogProgress={onSelectLogProgress}
      />,
    );
    expect(screen.getByTestId('quick-add-log-progress').textContent).toContain(
      'Pick a book to update page or %',
    );

    rerender(
      <QuickAddSheet
        isOpen={true}
        onClose={onClose}
        currentlyReadingCount={1}
        totalBookCount={3}
        onSelectScan={onSelectScan}
        onSelectLogProgress={onSelectLogProgress}
      />,
    );
    expect(screen.getByTestId('quick-add-log-progress').textContent).toContain(
      '1 book in progress',
    );

    rerender(
      <QuickAddSheet
        isOpen={true}
        onClose={onClose}
        currentlyReadingCount={2}
        totalBookCount={3}
        onSelectScan={onSelectScan}
        onSelectLogProgress={onSelectLogProgress}
      />,
    );
    expect(screen.getByTestId('quick-add-log-progress').textContent).toContain(
      '2 books in progress',
    );
  });

  it('invokes callbacks for Scan Book, Log Reading Progress, and Close', () => {
    const onClose = vi.fn();
    const onSelectScan = vi.fn();
    const onSelectLogProgress = vi.fn();

    render(
      <QuickAddSheet
        isOpen={true}
        onClose={onClose}
        currentlyReadingCount={1}
        totalBookCount={2}
        onSelectScan={onSelectScan}
        onSelectLogProgress={onSelectLogProgress}
      />,
    );

    fireEvent.click(screen.getByTestId('quick-add-scan'));
    expect(onSelectScan).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('quick-add-log-progress'));
    expect(onSelectLogProgress).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('quick-add-sheet-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
