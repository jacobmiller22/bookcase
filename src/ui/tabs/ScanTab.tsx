import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, CameraOff, AlertCircle, Keyboard } from 'lucide-react';
import { useBarcodeScanner, useLibraryService } from '../../composition/AppContext';
import type { BookLocationSummary } from '../../domain/models';
import type { ScannerError, ScannerSession } from '../../ports/BarcodeScannerPort';

interface ScanTabProps {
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

export const ScanTab: React.FC<ScanTabProps> = ({
  onShowToast,
  onOpenDuplicate,
  onOpenManualBook,
}) => {
  const barcodeScanner = useBarcodeScanner();
  const libraryService = useLibraryService();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sessionRef = useRef<ScannerSession | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [scannerError, setScannerError] = useState<ScannerError | null>(null);
  const [manualIsbn, setManualIsbn] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);

  const processIsbn = useCallback(
    async (rawCode: string, allowDuplicate = false) => {
      setIsLookingUp(true);
      setManualError(null);
      try {
        const result = await libraryService.scanIsbn(rawCode, { allowDuplicate });
        if (result.status === 'invalid_isbn') {
          setManualError(`"${result.rawCode}" is not a valid ISBN-10 or ISBN-13.`);
          return;
        }
        if (result.status === 'duplicate') {
          const title = result.matches[0]?.book.title ?? `ISBN ${result.isbn13}`;
          onOpenDuplicate(title, result.matches, () => {
            void processIsbn(result.isbn13, true);
          });
          return;
        }
        if (result.status === 'needs_manual_entry') {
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
          onShowToast(`Added "${result.book.title}" to Unorganized`, result.book.id);
          setManualIsbn('');
        }
      } finally {
        setIsLookingUp(false);
      }
    },
    [libraryService, onOpenDuplicate, onOpenManualBook, onShowToast],
  );

  const stopCamera = useCallback(() => {
    sessionRef.current?.stop();
    sessionRef.current = null;
    setIsScanning(false);
  }, []);

  const startCamera = useCallback(async () => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    setScannerError(null);
    stopCamera();

    try {
      const session = await barcodeScanner.start(videoEl, {
        onBarcode: (rawValue) => {
          void processIsbn(rawValue);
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
  }, [barcodeScanner, processIsbn, stopCamera]);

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
    void processIsbn(trimmed);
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
        className="flex flex-col items-center justify-center gap-2 p-4 text-center text-white"
        data-testid="scanner-error"
      >
        <AlertCircle className="h-7 w-7 text-amber-400" />
        <p className="text-xs font-medium leading-relaxed text-slate-200">{detail}</p>
      </div>
    );
  };

  return (
    <div className="space-y-4 p-4" data-testid="scan-tab">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Scan ISBN</h2>
          <p className="text-xs text-slate-600">
            100% on-device barcode decoding · instant save to Unorganized
          </p>
        </div>
        <button
          type="button"
          onClick={() => (isScanning ? stopCamera() : void startCamera())}
          data-testid="camera-toggle-button"
          className={`flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition-colors ${
            isScanning
              ? 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-100'
              : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
        >
          {isScanning ? (
            <>
              <CameraOff className="h-4 w-4" />
              Stop Camera
            </>
          ) : (
            <>
              <Camera className="h-4 w-4" />
              Start Camera
            </>
          )}
        </button>
      </div>

      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-slate-300 bg-slate-950">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          data-testid="scanner-video"
          className={`h-full w-full object-cover ${isScanning ? 'block' : 'hidden'}`}
        />

        {isScanning && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-28 w-64 rounded-xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.35)]" />
          </div>
        )}

        {!isScanning && (
          <div className="flex h-full w-full items-center justify-center">
            {scannerError ? (
              renderScannerFallback(scannerError)
            ) : (
              <div className="flex flex-col items-center gap-2 px-6 text-center text-slate-300">
                <Camera className="h-8 w-8 text-slate-400" />
                <p className="text-xs">
                  Tap <strong>Start Camera</strong> to scan a book barcode, or enter an
                  ISBN manually below.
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
    </div>
  );
};
