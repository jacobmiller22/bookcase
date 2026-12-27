import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, CameraOff, AlertCircle, Keyboard, RotateCcw, CheckCircle2, BookPlus, ChevronRight } from 'lucide-react';
import {
  useBarcodeScanner,
  useHaptics,
  useLibrary,
  useLibraryService,
} from '../../composition/AppContext';
import { normalizeIsbn } from '../../domain/isbn';
import type { BookLocationSummary } from '../../domain/models';
import type { ScannerError, ScannerSession } from '../../ports/BarcodeScannerPort';

interface ScanTabProps {
  isScannerPaused: boolean;
  onShowToast: (message: string, bookId?: string) => void;
  onOpenDuplicate: (
    title: string,
    matches: readonly BookLocationSummary[],
    onAddAnotherCopy: () => void,
  ) => void;
  onOpenManualBook: (opts: {
    initialIsbn?: string;
    reasonMessage?: string;
  }) => void;
}

function captureVideoFrame(video: HTMLVideoElement | null): string | null {
  if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return null;
  }
}

export const ScanTab: React.FC<ScanTabProps> = ({
  isScannerPaused,
  onShowToast,
  onOpenDuplicate,
  onOpenManualBook,
}) => {
  useLibrary();
  const barcodeScanner = useBarcodeScanner();
  const haptics = useHaptics();
  const libraryService = useLibraryService();
  const defaultCaseName = libraryService.getDefaultCaseName();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sessionRef = useRef<ScannerSession | null>(null);
  const isProcessingRef = useRef(false);
  const isPausedRef = useRef(isScannerPaused);

  const [isScanning, setIsScanning] = useState(false);
  const [scannerError, setScannerError] = useState<ScannerError | null>(null);
  const [manualIsbn, setManualIsbn] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);

  const [capturedFrameUrl, setCapturedFrameUrl] = useState<string | null>(null);
  const [detectedIsbn, setDetectedIsbn] = useState<string | null>(null);
  const [scanStatusMessage, setScanStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    isPausedRef.current = isScannerPaused;
  }, [isScannerPaused]);

  const stopCamera = useCallback(() => {
    sessionRef.current?.stop();
    sessionRef.current = null;
    setIsScanning(false);
  }, []);

  const processIsbn = useCallback(
    async (
      rawCode: string,
      options: { allowDuplicate?: boolean; source: 'camera' | 'manual' },
    ) => {
      const { allowDuplicate = false, source } = options;

      if (source === 'camera') {
        if (isPausedRef.current || isProcessingRef.current) {
          return;
        }
        const normalized = normalizeIsbn(rawCode);
        if (!normalized) {
          return;
        }
        isProcessingRef.current = true;
        const snapshot = captureVideoFrame(videoRef.current);
        setCapturedFrameUrl(snapshot);
        stopCamera();
        setDetectedIsbn(normalized.isbn13);
        setScanStatusMessage('Looking up ISBN…');
        haptics.triggerScanSuccess();
      }

      setIsLookingUp(true);
      if (source === 'manual') {
        setManualError(null);
      }

      try {
        const result = await libraryService.scanIsbn(rawCode, { allowDuplicate });
        if (result.status === 'invalid_isbn') {
          if (source === 'manual') {
            setManualError(`"${result.rawCode}" is not a valid ISBN-10 or ISBN-13.`);
          }
          return;
        }
        if (result.status === 'duplicate') {
          haptics.triggerScanWarning();
          if (source === 'camera') {
            setScanStatusMessage('Already in library');
          }
          const title = result.matches[0]?.book.title ?? `ISBN ${result.isbn13}`;
          onOpenDuplicate(title, result.matches, () => {
            void processIsbn(result.isbn13, { allowDuplicate: true, source: 'manual' });
          });
          return;
        }
        if (result.status === 'needs_manual_entry') {
          if (source === 'camera') {
            setScanStatusMessage('Not found — enter details manually');
          }
          onOpenManualBook({
            initialIsbn: result.isbn13,
            reasonMessage:
              result.reason === 'not_found'
                ? `No Open Library match for ISBN ${result.isbn13}. Enter details manually.`
                : 'Open Library is unreachable right now. Enter details manually.',
          });
          return;
        }
        if (result.status === 'ingested') {
          if (source === 'camera') {
            setScanStatusMessage(`Added "${result.book.title}"`);
          }
          onShowToast(
            `Added "${result.book.title}" to ${libraryService.getDefaultCaseName()}`,
            result.book.id,
          );
          if (source === 'manual') {
            setManualIsbn('');
          }
        }
      } finally {
        setIsLookingUp(false);
        if (source === 'camera') {
          isProcessingRef.current = false;
        }
      }
    },
    [haptics, libraryService, onOpenDuplicate, onOpenManualBook, onShowToast, stopCamera],
  );

  const handleCameraBarcodeRef = useRef<(rawValue: string) => void>(() => {});
  useEffect(() => {
    handleCameraBarcodeRef.current = (rawValue: string) => {
      void processIsbn(rawValue, { source: 'camera' });
    };
  }, [processIsbn]);

  const startCamera = useCallback(async () => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    haptics.unlock();
    setScannerError(null);
    setCapturedFrameUrl(null);
    setDetectedIsbn(null);
    setScanStatusMessage(null);
    stopCamera();

    try {
      const session = await barcodeScanner.start(videoEl, {
        onBarcode: (rawValue) => {
          handleCameraBarcodeRef.current(rawValue);
        },
        onError: (err) => {
          setScannerError(err);
          setIsScanning(false);
        },
      });
      sessionRef.current = session;
      setIsScanning(true);
    } catch (err) {
      setScannerError({
        code: 'CAMERA_ERROR',
        message:
          err instanceof Error ? err.message : 'Unable to start camera viewfinder.',
      });
      setIsScanning(false);
    }
  }, [barcodeScanner, haptics, stopCamera]);

  useEffect(() => {
    return () => {
      sessionRef.current?.stop();
      sessionRef.current = null;
    };
  }, []);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualIsbn.trim();
    if (!trimmed) {
      setManualError('Enter an ISBN-10 or ISBN-13.');
      return;
    }
    void processIsbn(trimmed, { source: 'manual' });
  };

  const renderScannerFallback = (err: ScannerError) => {
    let detail = err.message;
    if (err.code === 'INSECURE_CONTEXT') {
      detail =
        'Camera access on iPhone Safari requires HTTPS. Open the HTTPS dev URL or use Manual ISBN entry below.';
    } else if (err.code === 'PERMISSION_DENIED') {
      detail =
        'Camera permission was denied. Allow camera access in Safari settings or use Manual ISBN entry below.';
    } else if (err.code === 'UNSUPPORTED') {
      detail =
        'Camera barcode scanning is unavailable in this browser. Use Manual ISBN entry below.';
    }

    return (
      <div
        className="flex flex-col items-center justify-center gap-3 p-4 text-center text-white"
        data-testid="scanner-error"
      >
        <AlertCircle className="h-7 w-7 text-amber-400" />
        <p className="text-xs font-medium leading-relaxed text-slate-200">{detail}</p>
        <button
          type="button"
          onClick={() => void startCamera()}
          data-testid="camera-toggle-button"
          className="flex min-h-[44px] items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-slate-900 shadow-lg hover:bg-slate-100 active:scale-[0.99]"
        >
          <RotateCcw className="h-4 w-4" />
          Retry Scanning
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-4 p-4" data-testid="scan-tab">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Scan ISBN</h2>
        <p className="text-xs text-slate-600">
          100% on-device barcode decoding · instant save to {defaultCaseName}
        </p>
      </div>

      <div
        className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-slate-300 bg-slate-950"
        data-testid="scanner-viewfinder"
      >
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          data-testid="scanner-video"
          className={`absolute inset-0 h-full w-full object-cover ${
            isScanning ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        />

        {isScanning && (
          <>
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-28 w-64 rounded-xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.35)]" />
            </div>

            <div className="absolute inset-x-0 bottom-3 flex justify-center">
              <button
                type="button"
                onClick={stopCamera}
                data-testid="camera-toggle-button"
                className="flex min-h-[44px] items-center gap-2 rounded-full bg-slate-900/75 px-5 text-sm font-semibold text-white shadow-lg backdrop-blur-md transition-colors hover:bg-slate-900/90"
              >
                <CameraOff className="h-4 w-4" />
                Stop Scanning
              </button>
            </div>
          </>
        )}

        {!isScanning && (capturedFrameUrl || detectedIsbn) && (
          <>
            {capturedFrameUrl && (
              <img
                src={capturedFrameUrl}
                alt="Captured barcode frame"
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}
            <div className="absolute inset-0 flex flex-col items-center justify-between bg-slate-950/45 p-4">
              <div
                className="mt-4 flex flex-col items-center gap-1.5 rounded-2xl bg-slate-900/85 px-4 py-2.5 text-center text-white shadow-lg backdrop-blur-md"
                data-testid="detected-isbn-overlay"
              >
                <div className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>ISBN {detectedIsbn}</span>
                </div>
                {scanStatusMessage && (
                  <p className="max-w-[240px] truncate text-xs text-slate-200">
                    {scanStatusMessage}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => void startCamera()}
                data-testid="camera-toggle-button"
                className="flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-slate-900 shadow-lg transition-transform hover:bg-slate-100 active:scale-[0.98]"
              >
                <Camera className="h-4 w-4" />
                Scan Another
              </button>
            </div>
          </>
        )}

        {!isScanning && !capturedFrameUrl && !detectedIsbn && (
          <div className="absolute inset-0 flex items-center justify-center">
            {scannerError ? (
              renderScannerFallback(scannerError)
            ) : (
              <div className="flex flex-col items-center gap-3 px-6 text-center text-slate-300">
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  data-testid="camera-toggle-button"
                  className="flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-slate-900 shadow-lg transition-transform hover:bg-slate-100 active:scale-[0.98]"
                >
                  <Camera className="h-4 w-4" />
                  Start Scanning
                </button>
                <p className="text-xs text-slate-300">
                  Point at a book&apos;s barcode, or enter an ISBN manually below.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      <form
        onSubmit={handleManualSubmit}
        className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4"
        data-testid="manual-isbn-form"
      >
        <label
          htmlFor="manual-isbn-input"
          className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600"
        >
          <Keyboard className="h-3.5 w-3.5" />
          Manual ISBN Entry
        </label>
        <div className="flex gap-2">
          <input
            id="manual-isbn-input"
            type="text"
            inputMode="numeric"
            value={manualIsbn}
            onChange={(e) => {
              setManualIsbn(e.target.value);
              setManualError(null);
            }}
            placeholder="e.g. 9780143127741"
            data-testid="manual-isbn-input"
            className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isLookingUp}
            data-testid="manual-isbn-submit"
            className="min-h-[44px] shrink-0 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {isLookingUp ? 'Looking up…' : 'Lookup'}
          </button>
        </div>
        {manualError && (
          <p className="text-xs font-medium text-red-700" data-testid="scan-error">
            {manualError}
          </p>
        )}
      </form>

      <button
        type="button"
        onClick={() => onOpenManualBook({})}
        data-testid="scan-add-manual-button"
        className="flex min-h-[56px] w-full items-center gap-3.5 rounded-2xl border border-slate-200 bg-white p-4 text-left transition-colors hover:bg-slate-50 active:bg-slate-100"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
          <BookPlus className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">
            Add Book Manually
          </span>
          <span className="block text-xs text-slate-500">
            No barcode or ISBN? Enter title and author directly.
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
      </button>
    </div>
  );
};
