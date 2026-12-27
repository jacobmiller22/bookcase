import { BarcodeDetector } from 'barcode-detector/ponyfill';
import type {
  BarcodeScannerCallbacks,
  BarcodeScannerPort,
  ScannerError,
  ScannerSession,
} from '../../ports/BarcodeScannerPort';

const SCAN_CADENCE_MS = 150;
const PER_CODE_COOLDOWN_MS = 2500;
const SUPPORTED_FORMATS = ['ean_13', 'ean_8', 'upc_a'] as const;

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
    const lastSeenByCode = new Map<string, number>();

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
            const lastSeen = lastSeenByCode.get(raw);
            if (lastSeen !== undefined && now - lastSeen < PER_CODE_COOLDOWN_MS) {
              continue;
            }
            lastSeenByCode.set(raw, now);
            callbacks.onBarcode(raw);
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
