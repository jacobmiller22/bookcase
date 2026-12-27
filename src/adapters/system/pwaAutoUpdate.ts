import type { AppUpdateCheckResult } from '../../ports/AppUpdatePort';

export const DEFAULT_SW_URL = '/sw.js';
export const DEFAULT_SW_SCOPE = '/';
export const DEFAULT_CHECK_INTERVAL_MS = 5 * 60 * 1000;
export const DEFAULT_MIN_CHECK_INTERVAL_MS = 15 * 1000;

export interface ServiceWorkerRegistrationLike {
  readonly installing?: unknown | null;
  readonly waiting?: unknown | null;
  update(): Promise<unknown>;
  addEventListener?(
    type: 'updatefound',
    listener: EventListenerOrEventListenerObject,
  ): void;
  removeEventListener?(
    type: 'updatefound',
    listener: EventListenerOrEventListenerObject,
  ): void;
}

export interface ServiceWorkerContainerLike {
  readonly controller: unknown | null;
  register(
    scriptURL: string,
    options?: RegistrationOptions,
  ): Promise<ServiceWorkerRegistrationLike>;
  addEventListener(type: 'controllerchange', listener: EventListener): void;
  removeEventListener(type: 'controllerchange', listener: EventListener): void;
}

export interface WindowLike {
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void;
  setInterval(handler: () => void, timeout?: number): number;
  clearInterval(id: number): void;
}

export interface DocumentLike {
  readonly readyState: DocumentReadyState;
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void;
}

export interface PwaAutoUpdateOptions {
  swUrl?: string;
  scope?: string;
  checkIntervalMs?: number;
  minCheckIntervalMs?: number;
  serviceWorker?: ServiceWorkerContainerLike | null;
  win?: WindowLike | null;
  doc?: DocumentLike | null;
  reload?: () => void;
  isOnline?: () => boolean;
  now?: () => number;
}

export interface PwaAutoUpdateHandle {
  stop(): void;
  checkNow(): Promise<AppUpdateCheckResult>;
}

const NOOP_HANDLE: PwaAutoUpdateHandle = {
  stop() {},
  async checkNow() {
    return {
      status: 'unavailable',
      reason: 'Update checks are not supported in this browser.',
    };
  },
};

/**
 * Registers the service worker with `updateViaCache: 'none'`, checks for
 * updates on app foreground/focus/pageshow/online and on a periodic interval,
 * and reloads automatically when a new service worker takes control.
 */
export function startPwaAutoUpdate(
  options: PwaAutoUpdateOptions = {},
): PwaAutoUpdateHandle {
  const serviceWorker =
    options.serviceWorker !== undefined
      ? options.serviceWorker
      : typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? navigator.serviceWorker
        : null;

  const win =
    options.win !== undefined
      ? options.win
      : typeof window !== 'undefined'
        ? window
        : null;

  const doc =
    options.doc !== undefined
      ? options.doc
      : typeof document !== 'undefined'
        ? document
        : null;

  if (!serviceWorker || !win || !doc) {
    return NOOP_HANDLE;
  }

  const swUrl = options.swUrl ?? DEFAULT_SW_URL;
  const scope = options.scope ?? DEFAULT_SW_SCOPE;
  const checkIntervalMs = options.checkIntervalMs ?? DEFAULT_CHECK_INTERVAL_MS;
  const minCheckIntervalMs =
    options.minCheckIntervalMs ?? DEFAULT_MIN_CHECK_INTERVAL_MS;
  const reload = options.reload ?? (() => window.location.reload());
  const isOnline =
    options.isOnline ??
    (() => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true));
  const now = options.now ?? (() => Date.now());

  let hasController = Boolean(serviceWorker.controller);
  let reloading = false;
  let registration: ServiceWorkerRegistrationLike | null = null;
  let registerPromise: Promise<void> | null = null;
  let lastCheckAt = 0;
  let inFlightCheck: Promise<AppUpdateCheckResult> | null = null;
  let stopped = false;

  const onControllerChange: EventListener = () => {
    if (stopped) {
      return;
    }
    if (!hasController) {
      // First-ever SW install claiming a freshly loaded page; do not reload.
      hasController = true;
      return;
    }
    if (!reloading) {
      reloading = true;
      reload();
    }
  };

  serviceWorker.addEventListener('controllerchange', onControllerChange);

  const ensureRegistered = (): Promise<void> => {
    if (stopped || registration) {
      return Promise.resolve();
    }
    if (registerPromise) {
      return registerPromise;
    }
    registerPromise = (async () => {
      try {
        const reg = await serviceWorker.register(swUrl, {
          scope,
          updateViaCache: 'none',
        });
        if (stopped) {
          return;
        }
        registration = reg;
        lastCheckAt = now();
      } catch {
        // Ignore registration failures (e.g. offline or restricted browser mode).
      } finally {
        registerPromise = null;
      }
    })();
    return registerPromise;
  };

  const executeRegistrationUpdate = (
    currentReg: ServiceWorkerRegistrationLike,
  ): Promise<AppUpdateCheckResult> => {
    if (reloading) {
      return Promise.resolve({ status: 'update_found' });
    }

    lastCheckAt = now();
    let updateFound = false;
    const onUpdateFound: EventListener = () => {
      updateFound = true;
    };
    currentReg.addEventListener?.('updatefound', onUpdateFound);

    let updatePromise: Promise<unknown>;
    try {
      updatePromise = Promise.resolve(currentReg.update());
    } catch {
      currentReg.removeEventListener?.('updatefound', onUpdateFound);
      return Promise.resolve(
        !isOnline()
          ? { status: 'offline' }
          : {
              status: 'error',
              message: 'Unable to check for updates right now. Please try again.',
            },
      );
    }

    return updatePromise.then(
      (): AppUpdateCheckResult => {
        currentReg.removeEventListener?.('updatefound', onUpdateFound);
        if (stopped) {
          return {
            status: 'unavailable',
            reason: 'Update checks are inactive.',
          };
        }
        const controlled = hasController || Boolean(serviceWorker.controller);
        const hasPendingWorker =
          Boolean(currentReg.installing) || Boolean(currentReg.waiting);
        if (reloading || (controlled && (updateFound || hasPendingWorker))) {
          return { status: 'update_found' };
        }
        return { status: 'up_to_date' };
      },
      (): AppUpdateCheckResult => {
        currentReg.removeEventListener?.('updatefound', onUpdateFound);
        if (!isOnline()) {
          return { status: 'offline' };
        }
        return {
          status: 'error',
          message: 'Unable to check for updates right now. Please try again.',
        };
      },
    );
  };

  const runUpdateCheck = (
    checkOptions: { force?: boolean; allowRegister?: boolean } = {},
  ): Promise<AppUpdateCheckResult> => {
    const { force = false, allowRegister = false } = checkOptions;
    if (stopped) {
      return Promise.resolve({
        status: 'unavailable',
        reason: 'Update checks are inactive.',
      });
    }
    if (!isOnline()) {
      return Promise.resolve({ status: 'offline' });
    }
    if (inFlightCheck) {
      return inFlightCheck;
    }

    if (!registration) {
      if (!allowRegister) {
        return Promise.resolve({
          status: 'unavailable',
          reason: 'Service worker is not registered yet.',
        });
      }

      const pendingCheck = ensureRegistered()
        .then((): Promise<AppUpdateCheckResult> => {
          if (stopped) {
            return Promise.resolve({
              status: 'unavailable',
              reason: 'Update checks are inactive.',
            });
          }
          if (!isOnline()) {
            return Promise.resolve({ status: 'offline' });
          }
          if (!registration) {
            return Promise.resolve({
              status: 'error',
              message: 'Unable to connect to the update service. Please try again.',
            });
          }
          return executeRegistrationUpdate(registration);
        })
        .finally(() => {
          if (inFlightCheck === pendingCheck) {
            inFlightCheck = null;
          }
        });

      inFlightCheck = pendingCheck;
      return pendingCheck;
    }

    if (!force && now() - lastCheckAt < minCheckIntervalMs) {
      return Promise.resolve({ status: 'up_to_date' });
    }

    const pendingCheck = executeRegistrationUpdate(registration).finally(() => {
      if (inFlightCheck === pendingCheck) {
        inFlightCheck = null;
      }
    });

    inFlightCheck = pendingCheck;
    return pendingCheck;
  };

  const onLoad: EventListener = () => {
    void ensureRegistered();
  };

  if (doc.readyState === 'complete') {
    void ensureRegistered();
  } else {
    win.addEventListener('load', onLoad, { once: true });
  }

  const onVisibilityChange: EventListener = () => {
    if (doc.visibilityState === 'visible') {
      void runUpdateCheck();
    }
  };

  const onFocus: EventListener = () => {
    void runUpdateCheck();
  };

  const onPageShow: EventListener = (event) => {
    if ((event as PageTransitionEvent).persisted) {
      void runUpdateCheck();
    }
  };

  const onOnline: EventListener = () => {
    void runUpdateCheck({ force: true });
  };

  doc.addEventListener('visibilitychange', onVisibilityChange);
  win.addEventListener('focus', onFocus);
  win.addEventListener('pageshow', onPageShow);
  win.addEventListener('online', onOnline);

  const intervalId = win.setInterval(() => {
    if (doc.visibilityState !== 'hidden') {
      void runUpdateCheck();
    }
  }, checkIntervalMs);

  return {
    stop() {
      if (stopped) {
        return;
      }
      stopped = true;
      win.clearInterval(intervalId);
      serviceWorker.removeEventListener('controllerchange', onControllerChange);
      win.removeEventListener('load', onLoad);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
      win.removeEventListener('focus', onFocus);
      win.removeEventListener('pageshow', onPageShow);
      win.removeEventListener('online', onOnline);
    },
    checkNow() {
      return runUpdateCheck({ force: true, allowRegister: true });
    },
  };
}
