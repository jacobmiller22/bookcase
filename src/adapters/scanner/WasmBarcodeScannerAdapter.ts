import { BarcodeDetector } from 'barcode-detector/ponyfill';
import { normalizeIsbn } from '../../domain/isbn';
import type {
  BarcodeScanCandidate,
  BarcodeScannerCallbacks,
  BarcodeScannerPort,
  ScannerError,
  ScannerSession,
} from '../../ports/BarcodeScannerPort';

const SCAN_CADENCE_MS = 150;
const SUPPORTED_FORMATS = ['ean_13', 'ean_8', 'upc_a'] as const;

export const REQUIRED_ISBN_CONFIRMATIONS = 3;
export const MAX_MISSED_CANDIDATE_FRAMES = 4;

/**
 * Selects the first detected barcode in a frame that normalizes to a valid ISBN-13,
 * skipping unrelated store/price add-on barcodes in the same frame.
 */
export function pickFirstValidIsbn(rawValues: readonly string[]): string | null {
  for (const raw of rawValues) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    const normalized = normalizeIsbn(trimmed);
    if (normalized) {
      return normalized.isbn13;
    }
  }
  return null;
}

/**
 * Picks either a valid ISBN-13 or an unverified 10/13-digit ISBN-like candidate
 * (ignoring 5-digit price add-ons and short codes).
 */
export function pickCandidateIsbn(
  rawValues: readonly string[],
): { readonly kind: 'valid' | 'unverified'; readonly value: string } | null {
  const validIsbn = pickFirstValidIsbn(rawValues);
  if (validIsbn) {
    return { kind: 'valid', value: validIsbn };
  }

  for (const raw of rawValues) {
    const clean = raw.replace(/[-\s]/g, '').toUpperCase();
    if (/^\d{13}$/.test(clean) || /^\d{9}[\dX]$/.test(clean)) {
      return { kind: 'unverified', value: clean };
    }
  }

  return null;
}

function areCandidatesEqual(
  a: BarcodeScanCandidate | null,
  b: BarcodeScanCandidate | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.rawValue === b.rawValue &&
    a.confirmations === b.confirmations &&
    a.requiredConfirmations === b.requiredConfirmations
  );
}

export interface IsbnFrameObservation {
  readonly confirmedIsbn: string | null;
  readonly candidate: BarcodeScanCandidate | null;
  readonly candidateChanged: boolean;
}

/**
 * Tracks multi-frame consensus for detected ISBN barcodes so transient
 * low-confidence reads can be surfaced before locking onto a confirmed ISBN.
 */
export class IsbnFrameConsensus {
  private readonly requiredConfirmations: number;
  private readonly maxMissedFrames: number;
  private validIsbn: string | null = null;
  private confirmations = 0;
  private missedFrames = 0;
  private lastCandidate: BarcodeScanCandidate | null = null;

  constructor(options?: {
    readonly requiredConfirmations?: number;
    readonly maxMissedFrames?: number;
  }) {
    this.requiredConfirmations =
      options?.requiredConfirmations ?? REQUIRED_ISBN_CONFIRMATIONS;
    this.maxMissedFrames = options?.maxMissedFrames ?? MAX_MISSED_CANDIDATE_FRAMES;
  }

  reset(): void {
    this.validIsbn = null;
    this.confirmations = 0;
    this.missedFrames = 0;
    this.lastCandidate = null;
  }

  observeFrame(rawValues: readonly string[]): IsbnFrameObservation {
    const picked = pickCandidateIsbn(rawValues);
    const prevCandidate = this.lastCandidate;

    if (picked?.kind === 'valid') {
      this.missedFrames = 0;
      if (this.validIsbn === picked.value) {
        this.confirmations += 1;
      } else {
        this.validIsbn = picked.value;
        this.confirmations = 1;
      }

      const nextCandidate: BarcodeScanCandidate = {
        rawValue: picked.value,
        confirmations: this.confirmations,
        requiredConfirmations: this.requiredConfirmations,
      };
      this.lastCandidate = nextCandidate;
      const candidateChanged = !areCandidatesEqual(prevCandidate, nextCandidate);

      if (this.confirmations >= this.requiredConfirmations) {
        return {
          confirmedIsbn: picked.value,
          candidate: nextCandidate,
          candidateChanged,
        };
      }

      return {
        confirmedIsbn: null,
        candidate: nextCandidate,
        candidateChanged,
      };
    }

    if (picked?.kind === 'unverified') {
      this.missedFrames = 0;
      this.validIsbn = null;
      this.confirmations = 0;

      const nextCandidate: BarcodeScanCandidate = {
        rawValue: picked.value,
        confirmations: 0,
        requiredConfirmations: this.requiredConfirmations,
      };
      this.lastCandidate = nextCandidate;

      return {
        confirmedIsbn: null,
        candidate: nextCandidate,
        candidateChanged: !areCandidatesEqual(prevCandidate, nextCandidate),
      };
    }

    this.missedFrames += 1;
    if (this.missedFrames >= this.maxMissedFrames) {
      const hadPreviousCandidate = prevCandidate !== null;
      this.reset();
      return {
        confirmedIsbn: null,
        candidate: null,
        candidateChanged: hadPreviousCandidate,
      };
    }

    return {
      confirmedIsbn: null,
      candidate: this.lastCandidate,
      candidateChanged: false,
    };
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
    const consensus = new IsbnFrameConsensus();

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
          const rawValues = barcodes
            .map((b) => b.rawValue)
            .filter((v): v is string => typeof v === 'string');
          const observation = consensus.observeFrame(rawValues);
          if (observation.confirmedIsbn) {
            callbacks.onCandidate?.(null);
            callbacks.onBarcode(observation.confirmedIsbn);
            return;
          }
          if (observation.candidateChanged) {
            callbacks.onCandidate?.(observation.candidate);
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
