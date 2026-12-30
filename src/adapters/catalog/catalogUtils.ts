export function parsePublishYear(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const match = raw.match(/\b(\d{4})\b/);
    if (match) {
      const year = Number.parseInt(match[1], 10);
      if (Number.isInteger(year) && year > 0) {
        return year;
      }
    }
  }
  return null;
}

export function parsePageCount(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number.parseInt(trimmed, 10);
      if (Number.isInteger(parsed) && parsed >= 1) {
        return parsed;
      }
    }
  }
  return null;
}

export function createCombinedSignal(
  timeoutMs: number,
  callerSignal: AbortSignal | undefined,
  providerLabel: string,
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };

  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort(
      new Error(`${providerLabel} request timed out after ${timeoutMs}ms`),
    );
  }, timeoutMs);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timerId);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    },
    didTimeout: () => timedOut,
  };
}
