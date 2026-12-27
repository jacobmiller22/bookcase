import { BarcodeDetector } from 'barcode-detector/ponyfill';
import { normalizeIsbn } from '../../domain/isbn';
import type {
  BarcodeScannerCallbacks,
  BarcodeScannerPort,
  ScannerError,
  ScannerSession,
} from '../../ports/BarcodeScannerPort';

const SCAN_CADENCE_MS = 150;
export const PER_CODE_COOLDOWN_MS = 2500;
const SUPPORTED_FORMATS = ['ean_13', 'ean_8', 'upc_a'] as const;

/**
 * Trailing ("must leave frame") cooldown tracker:
 * Every frame where a barcode is visible refreshes `lastSeenByKey` even when
 * suppressed, so holding the same book in front of the lens will never re-emit
 * until the barcode has been absent for at least `cooldownMs`.
 */
export class ScanCooldownTracker {
  private readonly lastSeenByKey = new Map<string, number>();

  constructor(private readonly cooldownMs: number = PER_CODE_COOLDOWN_MS) {}

  shouldEmit(rawCode: string, now: number): boolean {
    const trimmed = rawCode.trim();
    if (!trimmed) {
      return false;
    }
    const key = normalizeIsbn(trimmed)?.isbn13 ?? trimmed;
    const lastSeen = this.lastSeenByKey.get(key);
    this.lastSeenByKey.set(key, now);

    return lastSeen === undefined || now - lastSeen >= this.cooldownMs;
  }
}

function mapCameraError(error: unknown): ScannerError {
  if (error instanceof DOMException || (error instanceof Error && 'name' in error)) {
    const name = error.name;
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      return {
        code: 'PERMISSION_DENIED',
        message: 'Camera access was denied. Allow camera permissions or enter the ISBN manually.',
      };
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError') {
      return {
        code: 'CAMERA_ERROR',
        message: 'Unable to access a rear camera on this device.',
      };
    }
  }

  return {
    code: 'CAMERA_ERROR',
    message: error instanceof Error ? error.message : 'Failed to start camera barcode scanner.',
  };
}

export class WasmBarcodeScannerAdapter implements BarcodeScannerPort {
  isSupported(): boolean {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return false;
    }
    if (!window.isSecureContext) {
      return false;
    }
    return Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
  }

  async start(
    videoElement: HTMLVideoElement,
    callbacks: BarcodeScannerCallbacks,
  ): Promise<ScannerSession> {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      callbacks.onError({
        code: 'UNSUPPORTED',
        message: 'Barcode scanning is only available in a browser environment.',
      });
      return { stop: () => {} };
    }

    if (!window.isSecureContext) {
      callbacks.onError({
        code: 'INSECURE_CONTEXT',
        message: 'Camera access requires HTTPS (secure context). Use Manual ISBN entry or open via HTTPS.',
      });
      return { stop: () => {} };
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      callbacks.onError({
        code: 'UNSUPPORTED',
        message: 'Camera API (getUserMedia) is not supported in this browser.',
      });
      return { stop: () => {} };
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
    } catch (error) {
      callbacks.onError(mapCameraError(error));
      return { stop: () => {} };
    }

    let detector: BarcodeDetector;
    try {
      detector = new BarcodeDetector({
        formats: [...SUPPORTED_FORMATS],
      });
    } catch (error) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      callbacks.onError({
        code: 'UNSUPPORTED',
        message: error instanceof Error ? error.message : 'BarcodeDetector failed to initialize.',
      });
      return { stop: () => {} };
    }

    // Required for inline camera viewfinder playback on iOS Safari
    videoElement.playsInline = true;
    videoElement.muted = true;
    videoElement.autoplay = true;
    videoElement.srcObject = stream;

    try {
      await videoElement.play();
    } catch {
      // Some browsers resolve play() later when metadata arrives; loop checks readyState.
    }

    let stopped = false;
    let scanning = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const cooldownTracker = new ScanCooldownTracker(PER_CODE_COOLDOWN_MS);

    const scheduleNext = () => {
      if (stopped) {
        return;
      }
      timerId = setTimeout(() => {
        void tick();
      }, SCAN_CADENCE_MS);
    };

    const tick = async () => {
      if (stopped || scanning) {
        return;
      }

      if (videoElement.readyState >= 2 && videoElement.videoWidth > 0 && videoElement.videoHeight > 0) {
        scanning = true;
        try {
          const barcodes = await detector.detect(videoElement);
          const now = Date.now();

          for (const barcode of barcodes) {
            const raw = barcode.rawValue?.trim();
            if (!raw) {
              continue;
            }
            if (!cooldownTracker.shouldEmit(raw, now)) {
              continue;
            }
            callbacks.onBarcode(raw);
            // Emit at most one barcode per frame to prevent dual-barcode back-to-back triggers.
            break;
          }
        } catch {
          // Transient frame decode errors are ignored so scanning continues smoothly.
        } finally {
          scanning = false;
        }
      }

      scheduleNext();
    };

    scheduleNext();

    return {
      stop: () => {
        if (stopped) {
          return;
        }
        stopped = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        for (const track of stream.getTracks()) {
          track.stop();
        }
        videoElement.srcObject = null;
      },
    };
  }
}
