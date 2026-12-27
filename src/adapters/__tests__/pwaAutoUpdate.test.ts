import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CHECK_INTERVAL_MS,
  DEFAULT_MIN_CHECK_INTERVAL_MS,
  startPwaAutoUpdate,
  type DocumentLike,
  type ServiceWorkerContainerLike,
  type ServiceWorkerRegistrationLike,
  type WindowLike,
} from '../system/pwaAutoUpdate';
import { PwaAppUpdateAdapter } from '../system/PwaAppUpdateAdapter';

class FakeServiceWorkerContainer
  extends EventTarget
  implements ServiceWorkerContainerLike
{
  controller: unknown | null;
  register = vi.fn<ServiceWorkerContainerLike['register']>();

  constructor(controller: unknown | null = null) {
    super();
    this.controller = controller;
  }

  emitControllerChange(nextController: unknown = {}): void {
    this.controller = nextController;
    this.dispatchEvent(new Event('controllerchange'));
  }
}

class FakeWindow extends EventTarget implements WindowLike {
  setInterval(handler: () => void, timeout?: number): number {
    return globalThis.setInterval(handler, timeout) as unknown as number;
  }

  clearInterval(id: number): void {
    globalThis.clearInterval(id as unknown as ReturnType<typeof setInterval>);
  }
}

class FakeDocument extends EventTarget implements DocumentLike {
  readyState: DocumentReadyState = 'complete';
  visibilityState: DocumentVisibilityState = 'visible';
}

function createHarness(options?: {
  controller?: unknown | null;
  readyState?: DocumentReadyState;
  visibilityState?: DocumentVisibilityState;
  online?: boolean;
}) {
  const serviceWorker = new FakeServiceWorkerContainer(
    options?.controller ?? null,
  );
  const win = new FakeWindow();
  const doc = new FakeDocument();
  doc.readyState = options?.readyState ?? 'complete';
  doc.visibilityState = options?.visibilityState ?? 'visible';

  const registration = new EventTarget() as EventTarget &
    ServiceWorkerRegistrationLike & {
      installing: unknown | null;
      waiting: unknown | null;
      update: ReturnType<typeof vi.fn<ServiceWorkerRegistrationLike['update']>>;
    };
  registration.installing = null;
  registration.waiting = null;
  registration.update = vi
    .fn<ServiceWorkerRegistrationLike['update']>()
    .mockResolvedValue(undefined);
  serviceWorker.register.mockResolvedValue(registration);

  const reload = vi.fn();
  let online = options?.online ?? true;

  return {
    serviceWorker,
    win,
    doc,
    registration,
    reload,
    setOnline(value: boolean) {
      online = value;
    },
    isOnline: () => online,
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('startPwaAutoUpdate', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('registers /sw.js with updateViaCache: none immediately when document is complete', async () => {
    const h = createHarness({ readyState: 'complete' });
    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();

    expect(h.serviceWorker.register).toHaveBeenCalledTimes(1);
    expect(h.serviceWorker.register).toHaveBeenCalledWith('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });

    handle.stop();
  });

  it('defers registration until window load when document is still loading', async () => {
    const h = createHarness({ readyState: 'loading' });
    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();
    expect(h.serviceWorker.register).not.toHaveBeenCalled();

    h.win.dispatchEvent(new Event('load'));
    await flushMicrotasks();
    expect(h.serviceWorker.register).toHaveBeenCalledTimes(1);

    handle.stop();
  });

  it('does not reload on first-install controllerchange, but reloads on a subsequent controllerchange', async () => {
    const h = createHarness({ controller: null });
    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();

    // First-ever SW install claims the page -> no reload.
    h.serviceWorker.emitControllerChange({ state: 'activated' });
    expect(h.reload).not.toHaveBeenCalled();

    // Subsequent SW update takes control -> reload once.
    h.serviceWorker.emitControllerChange({ state: 'activated' });
    expect(h.reload).toHaveBeenCalledTimes(1);

    // Further controllerchange events do not trigger duplicate reloads.
    h.serviceWorker.emitControllerChange({ state: 'activated' });
    expect(h.reload).toHaveBeenCalledTimes(1);

    handle.stop();
  });

  it('reloads once on first controllerchange when returning with an existing controller', async () => {
    const h = createHarness({ controller: { state: 'activated' } });
    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();

    h.serviceWorker.emitControllerChange({ state: 'activated' });
    expect(h.reload).toHaveBeenCalledTimes(1);

    h.serviceWorker.emitControllerChange({ state: 'activated' });
    expect(h.reload).toHaveBeenCalledTimes(1);

    handle.stop();
  });

  it('checks for updates on visibilitychange (visible only), focus, pageshow (persisted only), online, and interval', async () => {
    const h = createHarness({ controller: {} });
    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();

    // visibilitychange -> hidden should NOT trigger update
    vi.advanceTimersByTime(DEFAULT_MIN_CHECK_INTERVAL_MS);
    h.doc.visibilityState = 'hidden';
    h.doc.dispatchEvent(new Event('visibilitychange'));
    expect(h.registration.update).toHaveBeenCalledTimes(0);

    // visibilitychange -> visible SHOULD trigger update
    h.doc.visibilityState = 'visible';
    h.doc.dispatchEvent(new Event('visibilitychange'));
    expect(h.registration.update).toHaveBeenCalledTimes(1);
    await flushMicrotasks();

    // focus after throttle window
    vi.advanceTimersByTime(DEFAULT_MIN_CHECK_INTERVAL_MS);
    h.win.dispatchEvent(new Event('focus'));
    expect(h.registration.update).toHaveBeenCalledTimes(2);
    await flushMicrotasks();

    // pageshow with persisted=false should NOT trigger update
    vi.advanceTimersByTime(DEFAULT_MIN_CHECK_INTERVAL_MS);
    const nonPersisted = new Event('pageshow') as PageTransitionEvent & {
      persisted: boolean;
    };
    Object.defineProperty(nonPersisted, 'persisted', { value: false });
    h.win.dispatchEvent(nonPersisted);
    expect(h.registration.update).toHaveBeenCalledTimes(2);

    // pageshow with persisted=true SHOULD trigger update
    const persisted = new Event('pageshow') as PageTransitionEvent & {
      persisted: boolean;
    };
    Object.defineProperty(persisted, 'persisted', { value: true });
    h.win.dispatchEvent(persisted);
    expect(h.registration.update).toHaveBeenCalledTimes(3);
    await flushMicrotasks();

    // online bypasses throttle window
    h.win.dispatchEvent(new Event('online'));
    expect(h.registration.update).toHaveBeenCalledTimes(4);
    await flushMicrotasks();

    // periodic 5-minute interval triggers update when visible
    vi.advanceTimersByTime(DEFAULT_CHECK_INTERVAL_MS);
    expect(h.registration.update).toHaveBeenCalledTimes(5);

    handle.stop();
  });

  it('skips periodic checks when hidden or offline', async () => {
    const h = createHarness({ controller: {} });
    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();

    h.doc.visibilityState = 'hidden';
    vi.advanceTimersByTime(DEFAULT_CHECK_INTERVAL_MS);
    expect(h.registration.update).not.toHaveBeenCalled();

    h.doc.visibilityState = 'visible';
    h.setOnline(false);
    vi.advanceTimersByTime(DEFAULT_CHECK_INTERVAL_MS);
    expect(h.registration.update).not.toHaveBeenCalled();

    h.setOnline(true);
    vi.advanceTimersByTime(DEFAULT_CHECK_INTERVAL_MS);
    expect(h.registration.update).toHaveBeenCalledTimes(1);

    handle.stop();
  });

  it('coalesces burst events within minCheckIntervalMs and allows checking again after it elapses', async () => {
    const h = createHarness({ controller: {} });
    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();

    vi.advanceTimersByTime(DEFAULT_MIN_CHECK_INTERVAL_MS);
    h.doc.dispatchEvent(new Event('visibilitychange'));
    h.win.dispatchEvent(new Event('focus'));
    const persisted = new Event('pageshow') as PageTransitionEvent & {
      persisted: boolean;
    };
    Object.defineProperty(persisted, 'persisted', { value: true });
    h.win.dispatchEvent(persisted);

    expect(h.registration.update).toHaveBeenCalledTimes(1);
    await flushMicrotasks();

    vi.advanceTimersByTime(DEFAULT_MIN_CHECK_INTERVAL_MS - 1);
    h.win.dispatchEvent(new Event('focus'));
    expect(h.registration.update).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    h.win.dispatchEvent(new Event('focus'));
    expect(h.registration.update).toHaveBeenCalledTimes(2);

    handle.stop();
  });

  it('deduplicates concurrent update calls while an update promise is pending', async () => {
    const h = createHarness({ controller: {} });
    let resolveUpdate!: () => void;
    (h.registration.update as ReturnType<typeof vi.fn>).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveUpdate = resolve;
        }),
    );

    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();

    const p1 = handle.checkNow();
    const p2 = handle.checkNow();
    expect(h.registration.update).toHaveBeenCalledTimes(1);

    resolveUpdate();
    await Promise.all([p1, p2]);

    const p3 = handle.checkNow();
    expect(h.registration.update).toHaveBeenCalledTimes(2);
    resolveUpdate();
    await p3;

    handle.stop();
  });

  it('swallows rejected register and update promises without unhandled rejections', async () => {
    const h1 = createHarness();
    h1.serviceWorker.register.mockRejectedValueOnce(new Error('offline'));

    const handle1 = startPwaAutoUpdate({
      serviceWorker: h1.serviceWorker,
      win: h1.win,
      doc: h1.doc,
      reload: h1.reload,
      isOnline: h1.isOnline,
    });
    await flushMicrotasks();
    handle1.stop();

    const h2 = createHarness({ controller: {} });
    (h2.registration.update as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('network error'),
    );
    const handle2 = startPwaAutoUpdate({
      serviceWorker: h2.serviceWorker,
      win: h2.win,
      doc: h2.doc,
      reload: h2.reload,
      isOnline: h2.isOnline,
    });
    await flushMicrotasks();
    await expect(handle2.checkNow()).resolves.toEqual({
      status: 'error',
      message: 'Unable to check for updates right now. Please try again.',
    });
    handle2.stop();
  });

  it('clears timers and removes all listeners on stop()', async () => {
    const h = createHarness({ controller: {} });
    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();
    handle.stop();

    vi.advanceTimersByTime(DEFAULT_CHECK_INTERVAL_MS * 2);
    h.doc.dispatchEvent(new Event('visibilitychange'));
    h.win.dispatchEvent(new Event('focus'));
    h.win.dispatchEvent(new Event('online'));
    h.serviceWorker.emitControllerChange({ state: 'activated' });

    expect(h.registration.update).not.toHaveBeenCalled();
    expect(h.reload).not.toHaveBeenCalled();
  });

  it('checkNow() returns up_to_date when no update is found', async () => {
    const h = createHarness({ controller: { state: 'activated' } });
    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();
    await expect(handle.checkNow()).resolves.toEqual({ status: 'up_to_date' });
    handle.stop();
  });

  it('checkNow() returns update_found when updatefound fires or installing/waiting worker exists on controlled page', async () => {
    const h = createHarness({ controller: { state: 'activated' } });
    h.registration.update.mockImplementationOnce(async () => {
      h.registration.installing = { state: 'installing' };
      h.registration.dispatchEvent(new Event('updatefound'));
    });

    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();
    await expect(handle.checkNow()).resolves.toEqual({ status: 'update_found' });
    handle.stop();
  });

  it('checkNow() returns up_to_date during first-ever install when controller is null', async () => {
    const h = createHarness({ controller: null });
    h.registration.update.mockImplementationOnce(async () => {
      h.registration.installing = { state: 'installing' };
      h.registration.dispatchEvent(new Event('updatefound'));
    });

    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();
    await expect(handle.checkNow()).resolves.toEqual({ status: 'up_to_date' });
    handle.stop();
  });

  it('checkNow() returns offline when offline and unavailable when serviceWorker is null or stopped', async () => {
    const noopHandle = startPwaAutoUpdate({
      serviceWorker: null,
      win: new FakeWindow(),
      doc: new FakeDocument(),
    });
    await expect(noopHandle.checkNow()).resolves.toEqual({
      status: 'unavailable',
      reason: 'Update checks are not supported in this browser.',
    });

    const h = createHarness({ controller: {}, online: false });
    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await expect(handle.checkNow()).resolves.toEqual({ status: 'offline' });

    h.setOnline(true);
    handle.stop();
    await expect(handle.checkNow()).resolves.toEqual({
      status: 'unavailable',
      reason: 'Update checks are inactive.',
    });
  });

  it('checkNow() retries registration if initial register failed while offline', async () => {
    const h = createHarness({ controller: {} });
    h.serviceWorker.register
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(h.registration);

    const handle = startPwaAutoUpdate({
      serviceWorker: h.serviceWorker,
      win: h.win,
      doc: h.doc,
      reload: h.reload,
      isOnline: h.isOnline,
    });

    await flushMicrotasks();
    expect(h.serviceWorker.register).toHaveBeenCalledTimes(1);

    const result = await handle.checkNow();
    expect(result).toEqual({ status: 'up_to_date' });
    expect(h.serviceWorker.register).toHaveBeenCalledTimes(2);
    expect(h.registration.update).toHaveBeenCalledTimes(1);
    handle.stop();
  });
});

describe('PwaAppUpdateAdapter', () => {
  it('delegates checkForUpdate() to handle.checkNow() when handle is provided', async () => {
    const checkNow = vi.fn(async () => ({ status: 'up_to_date' as const }));
    const adapter = new PwaAppUpdateAdapter({
      stop: vi.fn(),
      checkNow,
    });

    await expect(adapter.checkForUpdate()).resolves.toEqual({
      status: 'up_to_date',
    });
    expect(checkNow).toHaveBeenCalledTimes(1);
  });

  it('returns unavailable with configured reason when handle is null', async () => {
    const adapter = new PwaAppUpdateAdapter(
      null,
      'Update checks are only available in production builds.',
    );

    await expect(adapter.checkForUpdate()).resolves.toEqual({
      status: 'unavailable',
      reason: 'Update checks are only available in production builds.',
    });
  });
});
