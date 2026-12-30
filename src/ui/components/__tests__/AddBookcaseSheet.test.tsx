import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AddBookcaseSheet } from '../AddBookcaseSheet';

describe('AddBookcaseSheet', () => {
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

  it('renders a modal dialog with title "Add Bookcase" when open and nothing when closed', () => {
    const { rerender } = render(
      <AddBookcaseSheet
        isOpen={false}
        onClose={vi.fn()}
        onCreateCase={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('new-case-sheet')).toBeNull();

    rerender(
      <AddBookcaseSheet
        isOpen={true}
        onClose={vi.fn()}
        onCreateCase={vi.fn()}
      />,
    );

    const dialog = screen.getByTestId('new-case-sheet');
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.textContent).toContain('Add Bookcase');
    expect(screen.getByTestId('new-case-form')).toBeTruthy();
  });

  it('shows a validation error and stays open when submitted with empty or whitespace name', () => {
    const onCreateCase = vi.fn();
    const onClose = vi.fn();

    render(
      <AddBookcaseSheet
        isOpen={true}
        onClose={onClose}
        onCreateCase={onCreateCase}
      />,
    );

    fireEvent.change(screen.getByTestId('new-case-input'), {
      target: { value: '   ' },
    });
    fireEvent.click(screen.getByTestId('new-case-submit'));

    expect(screen.getByTestId('new-case-error').textContent).toBe(
      'Please enter a bookcase name.',
    );
    expect(onCreateCase).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('submits trimmed name and optional first shelf, calling onCreateCase and onClose', () => {
    const onCreateCase = vi.fn();
    const onClose = vi.fn();

    const { rerender } = render(
      <AddBookcaseSheet
        isOpen={true}
        onClose={onClose}
        onCreateCase={onCreateCase}
      />,
    );

    fireEvent.change(screen.getByTestId('new-case-input'), {
      target: { value: '  Study  ' },
    });
    fireEvent.change(screen.getByTestId('new-case-shelf-input'), {
      target: { value: '  Top Shelf  ' },
    });
    fireEvent.click(screen.getByTestId('new-case-submit'));

    expect(onCreateCase).toHaveBeenCalledWith('Study', 'Top Shelf');
    expect(onClose).toHaveBeenCalledTimes(1);

    // Reopen and submit without first shelf -> passes undefined
    rerender(
      <AddBookcaseSheet
        isOpen={false}
        onClose={onClose}
        onCreateCase={onCreateCase}
      />,
    );
    rerender(
      <AddBookcaseSheet
        isOpen={true}
        onClose={onClose}
        onCreateCase={onCreateCase}
      />,
    );

    expect((screen.getByTestId('new-case-input') as HTMLInputElement).value).toBe('');
    expect(
      (screen.getByTestId('new-case-shelf-input') as HTMLInputElement).value,
    ).toBe('');

    fireEvent.change(screen.getByTestId('new-case-input'), {
      target: { value: 'Nightstand' },
    });
    fireEvent.change(screen.getByTestId('new-case-shelf-input'), {
      target: { value: '   ' },
    });
    fireEvent.click(screen.getByTestId('new-case-submit'));

    expect(onCreateCase).toHaveBeenLastCalledWith('Nightstand', undefined);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('closes on Cancel, close button, backdrop click, and Escape, and resets inputs on reopen', () => {
    const onClose = vi.fn();

    const { rerender } = render(
      <AddBookcaseSheet
        isOpen={true}
        onClose={onClose}
        onCreateCase={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByTestId('new-case-input'), {
      target: { value: 'Draft Name' },
    });
    fireEvent.change(screen.getByTestId('new-case-shelf-input'), {
      target: { value: 'Draft Shelf' },
    });

    fireEvent.click(screen.getByTestId('new-case-cancel'));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('new-case-sheet-close'));
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByTestId('new-case-sheet-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(3);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(4);

    // Reopening resets previous draft values
    rerender(
      <AddBookcaseSheet
        isOpen={false}
        onClose={onClose}
        onCreateCase={vi.fn()}
      />,
    );
    rerender(
      <AddBookcaseSheet
        isOpen={true}
        onClose={onClose}
        onCreateCase={vi.fn()}
      />,
    );

    expect((screen.getByTestId('new-case-input') as HTMLInputElement).value).toBe('');
    expect(
      (screen.getByTestId('new-case-shelf-input') as HTMLInputElement).value,
    ).toBe('');
  });
});
