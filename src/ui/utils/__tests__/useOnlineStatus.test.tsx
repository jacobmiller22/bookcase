import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useOnlineStatus } from '../useOnlineStatus';

function OnlineIndicatorHarness() {
  const isOnline = useOnlineStatus();
  return <span data-testid="status">{isOnline ? 'online' : 'offline'}</span>;
}

describe('useOnlineStatus', () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(
    Navigator.prototype,
    'onLine',
  );

  afterEach(() => {
    cleanup();
    if (originalDescriptor) {
      Object.defineProperty(Navigator.prototype, 'onLine', originalDescriptor);
    }
  });

  it('reads navigator.onLine and reacts to offline/online window events', () => {
    let onlineValue = true;
    Object.defineProperty(Navigator.prototype, 'onLine', {
      configurable: true,
      get: () => onlineValue,
    });

    render(<OnlineIndicatorHarness />);
    expect(screen.getByTestId('status').textContent).toBe('online');

    act(() => {
      onlineValue = false;
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByTestId('status').textContent).toBe('offline');

    act(() => {
      onlineValue = true;
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.getByTestId('status').textContent).toBe('online');
  });
});
