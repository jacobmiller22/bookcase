import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Camera,
  CameraOff,
  AlertCircle,
  RotateCcw,
  CheckCircle2,
  Plus,
  Eye,
  FolderInput,
  BookPlus,
} from 'lucide-react';
import {
  useBarcodeScanner,
  useHaptics,
  useLibrary,
  useLibraryService,
} from '../../composition/AppContext';
import { normalizeIsbn } from '../../domain/isbn';
import type { BookLocationSummary, LibraryBook } from '../../domain/models';
import type {
  BarcodeScanCandidate,
  ScannerError,
  ScannerSession,
} from '../../ports/BarcodeScannerPort';
import { Book3D } from '../components/Book3D';
import { BottomSheet } from '../components/BottomSheet';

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
  onOpenBookDetail: (bookId: string) => void;
  onOrganizeBook: (book: LibraryBook) => void;
}

const BARCODE_BARS: ReadonlyArray<{
  readonly x: number;
  readonly w: number;
  readonly guard?: boolean;
}> = [
  { x: 10, w: 2.5, guard: true },
  { x: 15, w: 2.5, guard: true },
  { x: 21, w: 4 },
  { x: 28, w: 2 },
  { x: 33, w: 5.5 },
  { x: 42, w: 2 },
  { x: 47, w: 3.5 },
  { x: 54, w: 2 },
  { x: 59, w: 5 },
  { x: 67, w: 2.5 },
  { x: 73, w: 4 },
  { x: 80, w: 2 },
  { x: 86, w: 2.5, guard: true },
  { x: 91, w: 2.5, guard: true },
  { x: 98, w: 4.5 },
  { x: 106, w: 2 },
  { x: 111, w: 3 },
  { x: 117, w: 5.5 },
  { x: 126, w: 2 },
  { x: 131, w: 4 },
  { x: 138, w: 2.5 },
  { x: 144, w: 5 },
  { x: 152, w: 2 },
  { x: 157, w: 3.5 },
  { x: 164, w: 2.5, guard: true },
  { x: 169, w: 2.5, guard: true },
];

const BarcodeGuideSvg: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 180 64"
    fill="currentColor"
    aria-hidden="true"
    data-testid="scanner-barcode-guide"
    className={className}
  >
    {BARCODE_BARS.map((bar) => (
      <rect
        key={bar.x}
        x={bar.x}
        y={6}
        width={bar.w}
        height={bar.guard ? 52 : 44}
        rx={0.5}
      />
    ))}
  </svg>
);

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
  onOpenBookDetail,
  onOrganizeBook,
}) => {
  useLibrary();
  const barcodeScanner = useBarcodeScanner();
  const haptics = useHaptics();
  const libraryService = useLibraryService();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const sessionRef = useRef<ScannerSession | null>(null);
  const startRequestIdRef = useRef(0);
  const isProcessingRef = useRef(false);
  const isPausedRef = useRef(isScannerPaused);

  const [isScanning, setIsScanning] = useState(false);
  const [isStartingCamera, setIsStartingCamera] = useState(true);
  const [scannerError, setScannerError] = useState<ScannerError | null>(null);
  const [isManualIsbnOpen, setIsManualIsbnOpen] = useState(false);
  const [manualIsbn, setManualIsbn] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);

  const [capturedFrameUrl, setCapturedFrameUrl] = useState<string | null>(null);
  const [detectedIsbn, setDetectedIsbn] = useState<string | null>(null);
  const [scanStatusMessage, setScanStatusMessage] = useState<string | null>(null);
  const [lowConfidenceCandidate, setLowConfidenceCandidate] =
    useState<BarcodeScanCandidate | null>(null);
  const [scannedBookId, setScannedBookId] = useState<string | null>(null);
  const [scannedIsbn, setScannedIsbn] = useState<string | null>(null);

  const scannedSummary = scannedBookId
    ? libraryService.getBookLocation(scannedBookId)
    : null;
  const scannedBook = scannedSummary?.book ?? null;

  useEffect(() => {
    if (scannedBookId !== null && !scannedBook) {
      setScannedBookId(null);
      setScannedIsbn(null);
    }
  }, [scannedBookId, scannedBook]);

  useEffect(() => {
    isPausedRef.current = isScannerPaused || isManualIsbnOpen;
  }, [isScannerPaused, isManualIsbnOpen]);

  useEffect(() => {
    if (!isManualIsbnOpen) return;
    const timer = window.setTimeout(() => {
      manualInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isManualIsbnOpen]);

  const stopCamera = useCallback(() => {
    startRequestIdRef.current += 1;
    sessionRef.current?.stop();
    sessionRef.current = null;
    setIsScanning(false);
    setIsStartingCamera(false);
    setLowConfidenceCandidate(null);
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
          if (source === 'camera') {
            setCapturedFrameUrl(null);
            setDetectedIsbn(null);
            setScanStatusMessage(null);
          } else {
            setManualError(`"${result.rawCode}" is not a valid ISBN-10 or ISBN-13.`);
          }
          return;
        }
        if (result.status === 'duplicate') {
          haptics.triggerScanWarning();
          setCapturedFrameUrl(null);
          setDetectedIsbn(null);
          setScanStatusMessage(null);
          setLowConfidenceCandidate(null);
          if (source === 'manual') {
            setIsManualIsbnOpen(false);
          }
          const title = result.matches[0]?.book.title ?? `ISBN ${result.isbn13}`;
          onOpenDuplicate(title, result.matches, () => {
            void processIsbn(result.isbn13, { allowDuplicate: true, source: 'manual' });
          });
          return;
        }
        if (result.status === 'needs_manual_entry') {
          setCapturedFrameUrl(null);
          setDetectedIsbn(null);
          setScanStatusMessage(null);
          setLowConfidenceCandidate(null);
          if (source === 'manual') {
            setIsManualIsbnOpen(false);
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
          const resolvedIsbn =
            result.book.isbn13 ?? normalizeIsbn(rawCode)?.isbn13 ?? rawCode;
          setScannedBookId(result.book.id);
          setScannedIsbn(resolvedIsbn);
          setCapturedFrameUrl(null);
          setDetectedIsbn(null);
          setScanStatusMessage(null);
          setLowConfidenceCandidate(null);
          onShowToast(
            `Added "${result.book.title}" to ${libraryService.getDefaultCaseName()}`,
            result.book.id,
          );
          if (source === 'manual') {
            setManualIsbn('');
            setIsManualIsbnOpen(false);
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

  const handleCameraCandidateRef = useRef<
    (candidate: BarcodeScanCandidate | null) => void
  >(() => {});
  useEffect(() => {
    handleCameraCandidateRef.current = (candidate: BarcodeScanCandidate | null) => {
      if (isPausedRef.current || isProcessingRef.current) {
        return;
      }
      setLowConfidenceCandidate(candidate);
    };
  }, []);

  const startCamera = useCallback(async () => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const requestId = startRequestIdRef.current + 1;
    startRequestIdRef.current = requestId;
    sessionRef.current?.stop();
    sessionRef.current = null;

    haptics.unlock();
    setIsScanning(false);
    setIsStartingCamera(true);
    setScannerError(null);
    setCapturedFrameUrl(null);
    setDetectedIsbn(null);
    setScanStatusMessage(null);
    setLowConfidenceCandidate(null);
    setScannedBookId(null);
    setScannedIsbn(null);

    let didError = false;
    try {
      const session = await barcodeScanner.start(videoEl, {
        onBarcode: (rawValue) => {
          if (startRequestIdRef.current !== requestId) return;
          handleCameraBarcodeRef.current(rawValue);
        },
        onCandidate: (candidate) => {
          if (startRequestIdRef.current !== requestId) return;
          handleCameraCandidateRef.current(candidate);
        },
        onError: (err) => {
          didError = true;
          if (startRequestIdRef.current !== requestId) return;
          setScannerError(err);
          setIsScanning(false);
          setIsStartingCamera(false);
          setLowConfidenceCandidate(null);
        },
      });
      if (startRequestIdRef.current !== requestId || didError) {
        session.stop();
        return;
      }
      sessionRef.current = session;
      setIsScanning(true);
      setIsStartingCamera(false);
    } catch (err) {
      if (startRequestIdRef.current !== requestId) return;
      setScannerError({
        code: 'CAMERA_ERROR',
        message:
          err instanceof Error ? err.message : 'Unable to start camera viewfinder.',
      });
      setIsScanning(false);
      setIsStartingCamera(false);
    }
  }, [barcodeScanner, haptics]);

  useEffect(() => {
    void startCamera();
    return () => {
      startRequestIdRef.current += 1;
      sessionRef.current?.stop();
      sessionRef.current = null;
    };
  }, [startCamera]);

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
        'Camera access on iPhone Safari requires HTTPS. Open the HTTPS dev URL or tap + ISBN below.';
    } else if (err.code === 'PERMISSION_DENIED') {
      detail =
        'Camera permission was denied. Allow camera access in Safari settings or tap + ISBN below.';
    } else if (err.code === 'UNSUPPORTED') {
      detail =
        'Camera barcode scanning is unavailable in this browser. Tap + ISBN below.';
    }

    return (
      <div
        className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-white"
        data-testid="scanner-error"
      >
        <AlertCircle className="h-7 w-7 text-amber-400" />
        <p className="max-w-xs text-xs font-medium leading-relaxed text-slate-200">
          {detail}
        </p>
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
      <div
        data-testid="scan-stage"
        className={
          scannedBook
            ? 'relative w-full'
            : 'relative h-[196px] w-full overflow-hidden rounded-2xl border border-slate-300 bg-slate-950'
        }
      >
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          data-testid="scanner-video"
          className={
            !scannedBook && isScanning
              ? 'absolute inset-0 h-full w-full object-cover opacity-100'
              : 'pointer-events-none absolute inset-0 h-0 w-0 opacity-0'
          }
        />

        {scannedBook ? (
          <div
            className="flex min-h-[196px] w-full items-center rounded-2xl border border-slate-200 bg-white p-4 shadow-sm animate-scan-summary"
            data-testid="scan-result-summary"
          >
            <div className="flex w-full items-center justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-1.5">
                <div
                  className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-700"
                  data-testid="scan-result-isbn"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{scannedBook.isbn13 ?? scannedIsbn}</span>
                </div>
                <h2
                  className="line-clamp-3 text-base font-bold leading-snug text-slate-900"
                  data-testid="scan-result-title"
                >
                  {scannedBook.title}
                </h2>
                <p
                  className="line-clamp-2 text-sm text-slate-600"
                  data-testid="scan-result-author"
                >
                  {scannedBook.authors.length > 0
                    ? scannedBook.authors.join(', ')
                    : 'Unknown author'}
                </p>
              </div>
              <div className="shrink-0 py-2 pr-1.5" data-testid="scan-result-cover">
                <Book3D
                  key={scannedBook.id}
                  coverUrl={scannedBook.coverUrl}
                  title={scannedBook.title}
                  authors={scannedBook.authors}
                  pageCount={scannedBook.pageCount}
                  publishedYear={scannedBook.publishedYear}
                  width={88}
                  defaultPose="angled"
                  interactive
                  tone="light"
                  testId="scan-result-book-3d"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="absolute inset-0" data-testid="scanner-viewfinder">
            {isScanning && (
              <>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-12">
                  <div
                    className={`flex h-[84px] w-[228px] items-center justify-center rounded-xl border-2 shadow-[0_0_0_9999px_rgba(15,23,42,0.4)] transition-colors ${
                      lowConfidenceCandidate
                        ? 'border-amber-400/90'
                        : 'border-emerald-400/90'
                    }`}
                  >
                    <BarcodeGuideSvg
                      className={`h-11 w-36 transition-opacity ${
                        lowConfidenceCandidate ? 'text-amber-200/25' : 'text-white/35'
                      }`}
                    />
                  </div>
                </div>

                {lowConfidenceCandidate && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-14 flex justify-center px-3">
                    <div
                      className="flex items-center gap-2 rounded-full bg-slate-900/80 px-3 py-1 text-xs text-amber-200 ring-1 ring-amber-400/40 backdrop-blur-md"
                      data-testid="low-confidence-isbn"
                    >
                      <span className="flex items-center gap-1" aria-hidden="true">
                        {Array.from(
                          { length: lowConfidenceCandidate.requiredConfirmations },
                          (_, i) => (
                            <span
                              key={i}
                              className={`h-1.5 w-1.5 rounded-full ${
                                i < lowConfidenceCandidate.confirmations
                                  ? 'bg-amber-300'
                                  : 'bg-amber-300/30'
                              }`}
                            />
                          ),
                        )}
                      </span>
                      <span className="font-medium text-amber-200/90">Reading</span>
                      <span className="font-mono font-semibold tracking-wide text-white">
                        {lowConfidenceCandidate.rawValue}
                      </span>
                    </div>
                  </div>
                )}

                <div className="absolute inset-x-0 bottom-2.5 flex justify-center">
                  <button
                    type="button"
                    onClick={stopCamera}
                    data-testid="camera-toggle-button"
                    className="flex min-h-[40px] items-center gap-2 rounded-full bg-slate-900/75 px-4 text-xs font-semibold text-white shadow-lg backdrop-blur-md transition-colors hover:bg-slate-900/90"
                  >
                    <CameraOff className="h-3.5 w-3.5" />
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
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/50 p-4">
                  <div
                    className="flex flex-col items-center gap-1 rounded-2xl bg-slate-900/85 px-4 py-2.5 text-center text-white shadow-lg backdrop-blur-md"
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
                </div>
              </>
            )}

            {!isScanning && !capturedFrameUrl && !detectedIsbn && (
              <div className="absolute inset-0 flex items-center justify-center">
                {scannerError ? (
                  renderScannerFallback(scannerError)
                ) : isStartingCamera ? (
                  <div
                    className="flex flex-col items-center gap-3 px-6 text-center"
                    data-testid="scanner-starting"
                  >
                    <div className="rounded-xl border border-white/15 bg-white/[0.04] px-5 py-2.5">
                      <BarcodeGuideSvg className="h-10 w-32 text-slate-300/60" />
                    </div>
                    <p className="text-xs font-medium text-slate-300">
                      Starting camera…
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3.5 px-6 text-center">
                    <div className="rounded-xl border border-white/15 bg-white/[0.04] px-5 py-2.5">
                      <BarcodeGuideSvg className="h-10 w-32 text-slate-300/60" />
                    </div>
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      data-testid="camera-toggle-button"
                      className="flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-slate-900 shadow-lg transition-transform hover:bg-slate-100 active:scale-[0.98]"
                    >
                      <Camera className="h-4 w-4" />
                      Start Scanning
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {scannedBook && (
        <div className="space-y-2.5" data-testid="scan-result-actions">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onOpenBookDetail(scannedBook.id)}
              data-testid="scan-result-view-button"
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50 active:bg-slate-100"
            >
              <Eye className="h-4 w-4" />
              View
            </button>
            <button
              type="button"
              onClick={() => onOrganizeBook(scannedBook)}
              data-testid="scan-result-organize-button"
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50 active:bg-slate-100"
            >
              <FolderInput className="h-4 w-4" />
              Organize
            </button>
          </div>
          <button
            type="button"
            onClick={() => void startCamera()}
            data-testid="scan-result-scan-another-button"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-800 active:bg-slate-950"
          >
            <Camera className="h-4 w-4" />
            Scan another
          </button>
        </div>
      )}

      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            stopCamera();
            setManualError(null);
            setIsManualIsbnOpen(true);
          }}
          data-testid="open-manual-isbn-button"
          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200"
        >
          <Plus className="h-4 w-4" strokeWidth={2.2} />
          <span>ISBN</span>
        </button>
        <span className="h-4 w-px bg-slate-200" aria-hidden="true" />
        <button
          type="button"
          onClick={() => {
            stopCamera();
            onOpenManualBook({});
          }}
          data-testid="scan-add-manual-button"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200"
        >
          <BookPlus className="h-4 w-4" strokeWidth={2} />
          <span>Add Manually</span>
        </button>
      </div>

      <BottomSheet
        isOpen={isManualIsbnOpen}
        onClose={() => setIsManualIsbnOpen(false)}
        title="Enter ISBN"
        testId="manual-isbn-sheet"
      >
        <form
          onSubmit={handleManualSubmit}
          className="space-y-3"
          data-testid="manual-isbn-form"
        >
          <div>
            <label
              htmlFor="manual-isbn-input"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
            >
              ISBN-10 or ISBN-13
            </label>
            <input
              ref={manualInputRef}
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
              className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>
          {manualError && (
            <p className="text-xs font-medium text-red-700" data-testid="scan-error">
              {manualError}
            </p>
          )}
          <button
            type="submit"
            disabled={isLookingUp}
            data-testid="manual-isbn-submit"
            className="min-h-[44px] w-full rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {isLookingUp ? 'Looking up…' : 'Lookup ISBN'}
          </button>
        </form>
      </BottomSheet>
    </div>
  );
};
