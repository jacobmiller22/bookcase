export const DEFAULT_SW_URL = '/sw.js';
export const DEFAULT_SW_SCOPE = '/';
export const DEFAULT_CHECK_INTERVAL_MS = 5 * 60 * 1000;
export const DEFAULT_MIN_CHECK_INTERVAL_MS = 15 * 1000;

export interface ServiceWorkerRegistrationLike {
  update(): Promise<unknown>;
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
  checkNow(): Promise<void>;
}

const NOOP_HANDLE: PwaAutoUpdateHandle = {
  stop() {},
  async checkNow() {},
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
  let lastCheckAt = 0;
  let inFlightCheck: Promise<void> | null = null;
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

  const registerSw = async (): Promise<void> => {
    if (stopped) {
      return;
    }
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
    }
  };

  const runUpdateCheck = (force = false): Promise<void> => {
    if (stopped || !registration || !isOnline()) {
      return Promise.resolve();
    }
    if (inFlightCheck) {
      return inFlightCheck;
    }
    if (!force && now() - lastCheckAt < minCheckIntervalMs) {
      return Promise.resolve();
    }

    lastCheckAt = now();
    const currentReg = registration;
    let updatePromise: Promise<unknown>;
    try {
      updatePromise = Promise.resolve(currentReg.update());
    } catch {
      return Promise.resolve();
    }

    inFlightCheck = updatePromise
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        inFlightCheck = null;
      });

    return inFlightCheck;
  };

  const onLoad: EventListener = () => {
    void registerSw();
  };

  if (doc.readyState === 'complete') {
    void registerSw();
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
    void runUpdateCheck(true);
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
      return runUpdateCheck(true);
    },
  };
}
