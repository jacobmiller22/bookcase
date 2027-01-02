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
  ArrowDownToLine,
} from 'lucide-react';
import {
  useBarcodeScanner,
  useHaptics,
  useLibrary,
  useLibraryService,
  useThemeId,
} from '../../composition/AppContext';
import { getThemeVisuals } from '../themes/themeVisuals';
import { normalizeIsbn } from '../../domain/isbn';
import { formatBookLocation } from '../../domain/libraryOperations';
import { parseProfileHandleFromQrPayload } from '../../domain/social';
import type { BookLocationSummary, CatalogBook, LibraryBook } from '../../domain/models';
import type {
  BarcodeScanCandidate,
  ScannerError,
  ScannerSession,
} from '../../ports/BarcodeScannerPort';
import { Book3D } from '../components/Book3D';
import { BottomSheet } from '../components/BottomSheet';

export type ScanMode = 'view' | 'import';

interface ScanTabProps {
  scanMode?: ScanMode;
  onScanModeChange?: (mode: ScanMode) => void;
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
  onOpenProfile?: (handle: string) => void;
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
  scanMode,
  onScanModeChange,
  isScannerPaused,
  onShowToast,
  onOpenDuplicate,
  onOpenManualBook,
  onOpenBookDetail,
  onOrganizeBook,
  onOpenProfile,
}) => {
  useLibrary();
  const barcodeScanner = useBarcodeScanner();
  const haptics = useHaptics();
  const libraryService = useLibraryService();
  const themeId = useThemeId();
  const themeVisuals = getThemeVisuals(themeId);
  const isPixelHud = themeVisuals.scannerReticle === 'pixel-hud';

  const [internalScanMode, setInternalScanMode] = useState<ScanMode>('view');
  const activeScanMode = scanMode ?? internalScanMode;
  const handleScanModeChange = useCallback(
    (mode: ScanMode) => {
      if (onScanModeChange) {
        onScanModeChange(mode);
      } else {
        setInternalScanMode(mode);
      }
    },
    [onScanModeChange],
  );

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
  const [previewedBook, setPreviewedBook] = useState<CatalogBook | null>(null);
  const [lookupMiss, setLookupMiss] = useState<{
    isbn13: string;
    reason: 'not_found' | 'offline_or_error';
    message?: string;
  } | null>(null);

  const scannedSummary = scannedBookId
    ? libraryService.getBookLocation(scannedBookId)
    : null;
  const scannedBook = scannedSummary?.book ?? null;
  const displayedBook = scannedBook ?? previewedBook;
  const isModeToggleDisabled = Boolean(displayedBook || lookupMiss || isLookingUp);
  const previewedExistingMatches =
    !scannedBook && previewedBook
      ? libraryService.findDuplicateMatches({
          isbn13: previewedBook.isbn13,
          isbn10: previewedBook.isbn10,
          title: previewedBook.title,
          authors: previewedBook.authors,
        })
      : [];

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
      options: {
        allowDuplicate?: boolean;
        source: 'camera' | 'manual';
        modeOverride?: ScanMode;
      },
    ) => {
      const { allowDuplicate = false, source, modeOverride } = options;
      const effectiveMode = modeOverride ?? activeScanMode;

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
        if (effectiveMode === 'view') {
          const result = await libraryService.lookupIsbn(rawCode);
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

          if (result.status === 'not_found' || result.status === 'offline_or_error') {
            setCapturedFrameUrl(null);
            setDetectedIsbn(null);
            setScanStatusMessage(null);
            setLowConfidenceCandidate(null);
            setScannedBookId(null);
            setPreviewedBook(null);
            setLookupMiss({
              isbn13: result.isbn13,
              reason: result.status,
              message: result.status === 'offline_or_error' ? result.message : undefined,
            });
            if (source === 'manual') {
              setIsManualIsbnOpen(false);
            }
            return;
          }

          const resolvedIsbn =
            result.catalogBook.isbn13 ?? normalizeIsbn(rawCode)?.isbn13 ?? rawCode;
          setScannedBookId(null);
          setPreviewedBook(result.catalogBook);
          setLookupMiss(null);
          setScannedIsbn(resolvedIsbn);
          setCapturedFrameUrl(null);
          setDetectedIsbn(null);
          setScanStatusMessage(null);
          setLowConfidenceCandidate(null);
          if (source === 'manual') {
            setManualIsbn('');
            setIsManualIsbnOpen(false);
          }
          return;
        }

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
          setPreviewedBook(null);
          setLookupMiss(null);
          if (source === 'manual') {
            setIsManualIsbnOpen(false);
          }
          const title = result.matches[0]?.book.title ?? `ISBN ${result.isbn13}`;
          onOpenDuplicate(title, result.matches, () => {
            void processIsbn(result.isbn13, {
              allowDuplicate: true,
              source: 'manual',
              modeOverride: 'import',
            });
          });
          return;
        }
        if (result.status === 'needs_manual_entry') {
          setCapturedFrameUrl(null);
          setDetectedIsbn(null);
          setScanStatusMessage(null);
          setLowConfidenceCandidate(null);
          setPreviewedBook(null);
          setLookupMiss(null);
          if (source === 'manual') {
            setIsManualIsbnOpen(false);
          }
          onOpenManualBook({
            initialIsbn: result.isbn13,
            reasonMessage:
              result.reason === 'not_found'
                ? `No catalog match found for ISBN ${result.isbn13}. Enter details manually.`
                : 'Online book catalogs are unreachable right now. Enter details manually.',
          });
          return;
        }
        if (result.status === 'ingested') {
          const resolvedIsbn =
            result.book.isbn13 ?? normalizeIsbn(rawCode)?.isbn13 ?? rawCode;
          setPreviewedBook(null);
          setLookupMiss(null);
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
    [
      activeScanMode,
      haptics,
      libraryService,
      onOpenDuplicate,
      onOpenManualBook,
      onShowToast,
      stopCamera,
    ],
  );

  const handleAddPreviewedToLibrary = useCallback(() => {
    if (!previewedBook) {
      return;
    }
    const res = libraryService.ingestCatalogBook(previewedBook);
    if (res.status === 'duplicate') {
      haptics.triggerScanWarning();
      onOpenDuplicate(previewedBook.title, res.matches, () => {
        const forced = libraryService.ingestCatalogBook(previewedBook, {
          allowDuplicate: true,
        });
        if (forced.status === 'ingested') {
          setScannedBookId(forced.book.id);
          setScannedIsbn(forced.book.isbn13 ?? previewedBook.isbn13 ?? scannedIsbn);
          setPreviewedBook(null);
          onShowToast(
            `Added "${forced.book.title}" to ${libraryService.getDefaultCaseName()}`,
            forced.book.id,
          );
        }
      });
      return;
    }
    setScannedBookId(res.book.id);
    setScannedIsbn(res.book.isbn13 ?? previewedBook.isbn13 ?? scannedIsbn);
    setPreviewedBook(null);
    onShowToast(
      `Added "${res.book.title}" to ${libraryService.getDefaultCaseName()}`,
      res.book.id,
    );
  }, [haptics, libraryService, onOpenDuplicate, onShowToast, previewedBook, scannedIsbn]);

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

  const handleCameraQrRef = useRef<(rawValue: string) => void>(() => {});
  useEffect(() => {
    handleCameraQrRef.current = (rawValue: string) => {
      if (isPausedRef.current || isProcessingRef.current || !onOpenProfile) {
        return;
      }
      const currentOrigin =
        typeof window !== 'undefined' ? window.location.origin : undefined;
      const handle = parseProfileHandleFromQrPayload(rawValue, currentOrigin);
      if (!handle) {
        return;
      }
      isProcessingRef.current = true;
      stopCamera();
      haptics.triggerScanSuccess();
      onOpenProfile(handle);
      isProcessingRef.current = false;
    };
  }, [haptics, onOpenProfile, stopCamera]);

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
    setPreviewedBook(null);
    setLookupMiss(null);

    let didError = false;
    try {
      const session = await barcodeScanner.start(
        videoEl,
        {
          onBarcode: (rawValue) => {
            if (startRequestIdRef.current !== requestId) return;
            handleCameraBarcodeRef.current(rawValue);
          },
          onQrCode: (rawValue) => {
            if (startRequestIdRef.current !== requestId) return;
            handleCameraQrRef.current(rawValue);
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
        },
        { mode: onOpenProfile ? 'isbn_and_qr' : 'isbn' },
      );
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
  }, [barcodeScanner, haptics, onOpenProfile]);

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
        className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-[var(--theme-text-primary)]"
        data-testid="scanner-error"
      >
        <AlertCircle className="h-7 w-7 text-[var(--theme-accent-primary)]" />
        <p className="type-caption max-w-xs font-medium text-[var(--theme-text-secondary)]">
          {detail}
        </p>
        <button
          type="button"
          onClick={() => void startCamera()}
          data-testid="camera-toggle-button"
          className="theme-button-primary type-control flex min-h-[44px] items-center gap-2 px-4 active:scale-[0.99]"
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
        role="group"
        aria-label="Scan mode"
        aria-disabled={isModeToggleDisabled}
        data-testid="scan-mode-toggle"
        className={`grid grid-cols-2 gap-1 rounded-[var(--theme-radius-panel)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] p-1 transition-opacity ${
          isModeToggleDisabled ? 'opacity-50' : ''
        }`}
      >
        <button
          type="button"
          disabled={isModeToggleDisabled}
          onClick={() => handleScanModeChange('view')}
          data-testid="scan-mode-view"
          aria-pressed={activeScanMode === 'view'}
          className={`type-control-sm flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--theme-radius-button)] border px-3 transition-colors disabled:cursor-not-allowed ${
            activeScanMode === 'view'
              ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)] shadow-[var(--theme-shadow-button)]'
              : 'border-transparent bg-transparent text-[var(--theme-text-secondary)] enabled:hover:text-[var(--theme-text-primary)]'
          }`}
        >
          <Eye className="h-3.5 w-3.5" />
          <span>View</span>
        </button>
        <button
          type="button"
          disabled={isModeToggleDisabled}
          onClick={() => handleScanModeChange('import')}
          data-testid="scan-mode-import"
          aria-pressed={activeScanMode === 'import'}
          className={`type-control-sm flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--theme-radius-button)] border px-3 transition-colors disabled:cursor-not-allowed ${
            activeScanMode === 'import'
              ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)] shadow-[var(--theme-shadow-button)]'
              : 'border-transparent bg-transparent text-[var(--theme-text-secondary)] enabled:hover:text-[var(--theme-text-primary)]'
          }`}
        >
          <ArrowDownToLine className="h-3.5 w-3.5" />
          <span>Auto Add</span>
        </button>
      </div>

      <div
        data-testid="scan-stage"
        className={
          displayedBook || lookupMiss
            ? 'relative w-full'
            : 'relative h-[196px] w-full overflow-hidden rounded-[var(--theme-radius-panel)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-input)]'
        }
      >
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          data-testid="scanner-video"
          className={
            !displayedBook && !lookupMiss && isScanning
              ? 'absolute inset-0 h-full w-full object-cover opacity-100'
              : 'pointer-events-none absolute inset-0 h-0 w-0 opacity-0'
          }
        />

        {displayedBook ? (
          <div
            className="theme-panel flex min-h-[196px] w-full items-center p-3.5 animate-scan-summary"
            data-testid="scan-result-summary"
          >
            <div className="flex w-full items-center justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div
                  className={`type-mono inline-flex items-center gap-1.5 rounded-[var(--theme-radius-pill)] px-2.5 py-0.5 ${
                    scannedBook
                      ? themeVisuals.statusPillClasses.completed
                      : themeVisuals.statusPillClasses.reading
                  }`}
                  data-testid="scan-result-isbn"
                >
                  {scannedBook ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Eye className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{displayedBook.isbn13 ?? scannedIsbn}</span>
                </div>
                <h2
                  className="type-title line-clamp-3 text-[var(--theme-text-primary)]"
                  data-testid="scan-result-title"
                >
                  {displayedBook.title}
                </h2>
                <p
                  className="type-body line-clamp-2 text-[var(--theme-text-secondary)]"
                  data-testid="scan-result-author"
                >
                  {displayedBook.authors.length > 0
                    ? displayedBook.authors.join(', ')
                    : 'Unknown author'}
                </p>
                {(displayedBook.publishedYear !== null ||
                  displayedBook.pageCount !== null) && (
                  <p
                    className="type-caption truncate text-[var(--theme-text-muted)]"
                    data-testid="scan-result-meta"
                  >
                    {[
                      displayedBook.publishedYear !== null
                        ? String(displayedBook.publishedYear)
                        : null,
                      displayedBook.pageCount !== null
                        ? `${displayedBook.pageCount} pages`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                {!scannedBook && previewedExistingMatches.length > 0 && (
                  <p
                    className="type-caption inline-flex max-w-full items-center gap-1 truncate font-medium text-[var(--theme-status-completed)]"
                    data-testid="scan-result-owned-badge"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      In library ·{' '}
                      {previewedExistingMatches.length === 1
                        ? formatBookLocation(
                            previewedExistingMatches[0]!.location,
                            libraryService.getDefaultCaseName(),
                          )
                        : `${previewedExistingMatches.length} copies`}
                    </span>
                  </p>
                )}
              </div>
              <div className="shrink-0 py-2 pr-1.5" data-testid="scan-result-cover">
                <Book3D
                  key={
                    scannedBook
                      ? scannedBook.id
                      : (previewedBook?.isbn13 ?? previewedBook?.title ?? 'preview')
                  }
                  coverUrl={displayedBook.coverUrl}
                  title={displayedBook.title}
                  authors={displayedBook.authors}
                  pageCount={displayedBook.pageCount}
                  publishedYear={displayedBook.publishedYear}
                  width={88}
                  defaultPose="angled"
                  interactive
                  testId="scan-result-book-3d"
                />
              </div>
            </div>
          </div>
        ) : lookupMiss ? (
          <div
            className="theme-panel flex min-h-[196px] w-full flex-col items-center justify-center gap-2.5 p-4 text-center animate-scan-summary"
            data-testid="scan-lookup-miss"
          >
            <AlertCircle className="h-6 w-6 text-[var(--theme-accent-primary)]" />
            <div
              className={`type-mono inline-flex items-center gap-1.5 rounded-[var(--theme-radius-pill)] px-2.5 py-0.5 ${themeVisuals.statusPillClasses.unread}`}
            >
              <span>ISBN {lookupMiss.isbn13}</span>
            </div>
            <p className="type-caption max-w-xs font-medium text-[var(--theme-text-secondary)]">
              {lookupMiss.reason === 'not_found'
                ? `No catalog match found for ISBN ${lookupMiss.isbn13}.`
                : 'Online book catalogs are unreachable right now.'}
            </p>
          </div>
        ) : (
          <div className="absolute inset-0" data-testid="scanner-viewfinder">
            {isScanning && (
              <>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-12">
                  {isPixelHud ? (
                    <div
                      data-testid="scanner-reticle-pixel-hud"
                      className={`relative flex h-[84px] w-[228px] items-center justify-center overflow-hidden rounded-[2px] border-2 shadow-[0_0_0_9999px_rgba(12,8,22,0.55)] transition-colors ${
                        lowConfidenceCandidate
                          ? 'border-[var(--theme-accent-primary)]'
                          : 'border-[var(--theme-status-completed)]'
                      }`}
                    >
                      <div
                        aria-hidden="true"
                        className="theme-ambient-anim absolute inset-x-0 top-0 h-0.5 bg-[var(--theme-accent-secondary)] shadow-[0_0_8px_var(--theme-accent-secondary)]"
                        style={{ animation: 'pixel-scan-beam 1.8s steps(6, end) infinite' }}
                      />
                      <BarcodeGuideSvg
                        className={`h-11 w-36 transition-opacity ${
                          lowConfidenceCandidate
                            ? 'text-[var(--theme-accent-primary)]/40'
                            : 'text-[var(--theme-text-primary)]/40'
                        }`}
                      />
                    </div>
                  ) : (
                    <div
                      data-testid="scanner-reticle-optical-brass"
                      className={`relative flex h-[84px] w-[228px] items-center justify-center rounded-xl border-2 shadow-[0_0_0_9999px_rgba(10,6,4,0.48)] transition-colors ${
                        lowConfidenceCandidate
                          ? 'border-[var(--theme-accent-primary)]'
                          : 'border-[var(--theme-status-completed)]/90'
                      }`}
                    >
                      <span className="absolute -left-0.5 -top-0.5 h-3 w-3 rounded-tl-lg border-l-2 border-t-2 border-[var(--theme-accent-primary)]" />
                      <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-tr-lg border-r-2 border-t-2 border-[var(--theme-accent-primary)]" />
                      <span className="absolute -bottom-0.5 -left-0.5 h-3 w-3 rounded-bl-lg border-b-2 border-l-2 border-[var(--theme-accent-primary)]" />
                      <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-br-lg border-b-2 border-r-2 border-[var(--theme-accent-primary)]" />
                      <BarcodeGuideSvg
                        className={`h-11 w-36 transition-opacity ${
                          lowConfidenceCandidate
                            ? 'text-[var(--theme-accent-primary)]/35'
                            : 'text-[var(--theme-text-primary)]/35'
                        }`}
                      />
                    </div>
                  )}
                </div>

                {lowConfidenceCandidate && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-14 flex justify-center px-3">
                    <div
                      className="theme-panel type-caption flex items-center gap-2 rounded-[var(--theme-radius-pill)] px-3 py-1 backdrop-blur-md"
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
                                  ? 'bg-[var(--theme-accent-primary)]'
                                  : 'bg-[var(--theme-accent-primary)]/30'
                              }`}
                            />
                          ),
                        )}
                      </span>
                      <span className="font-medium text-[var(--theme-accent-primary)]">
                        Reading
                      </span>
                      <span className="type-mono text-[var(--theme-text-primary)]">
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
                    className="theme-button-secondary type-control-sm flex min-h-[40px] items-center gap-2 rounded-[var(--theme-radius-pill)] px-4 backdrop-blur-md"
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
                <div className="absolute inset-0 flex items-center justify-center bg-[var(--theme-bg-backdrop)] p-4">
                  <div
                    className="theme-panel flex flex-col items-center gap-1 px-4 py-2.5 text-center backdrop-blur-md"
                    data-testid="detected-isbn-overlay"
                  >
                    <div className="type-mono flex items-center gap-1.5 font-bold text-[var(--theme-status-completed)]">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>ISBN {detectedIsbn}</span>
                    </div>
                    {scanStatusMessage && (
                      <p className="type-caption max-w-[240px] truncate text-[var(--theme-text-secondary)]">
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
                    <div className="theme-card px-5 py-2.5">
                      <BarcodeGuideSvg className="h-10 w-32 text-[var(--theme-text-muted)]" />
                    </div>
                    <p className="type-caption font-medium text-[var(--theme-text-secondary)]">
                      Starting camera…
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3.5 px-6 text-center">
                    <div className="theme-card px-5 py-2.5">
                      <BarcodeGuideSvg className="h-10 w-32 text-[var(--theme-text-muted)]" />
                    </div>
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      data-testid="camera-toggle-button"
                      className="theme-button-primary type-control flex min-h-[44px] items-center gap-2 px-5 active:scale-[0.98]"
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

      {(scannedBook || previewedBook || lookupMiss) && (
        <div className="space-y-2.5" data-testid="scan-result-actions">
          {scannedBook ? (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenBookDetail(scannedBook.id)}
                  data-testid="scan-result-view-button"
                  className="theme-button-secondary type-control flex min-h-[44px] items-center justify-center gap-2 px-4"
                >
                  <Eye className="h-4 w-4" />
                  View
                </button>
                <button
                  type="button"
                  onClick={() => onOrganizeBook(scannedBook)}
                  data-testid="scan-result-organize-button"
                  className="theme-button-secondary type-control flex min-h-[44px] items-center justify-center gap-2 px-4"
                >
                  <FolderInput className="h-4 w-4" />
                  Organize
                </button>
              </div>
              <button
                type="button"
                onClick={() => void startCamera()}
                data-testid="scan-result-scan-another-button"
                className="theme-button-primary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4"
              >
                <Camera className="h-4 w-4" />
                Scan another
              </button>
            </>
          ) : previewedBook ? (
            <>
              {previewedExistingMatches.length > 0 ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenBookDetail(previewedExistingMatches[0]!.book.id)
                    }
                    data-testid="scan-result-view-existing-button"
                    className="theme-button-secondary type-control flex min-h-[44px] items-center justify-center gap-2 px-4"
                  >
                    <Eye className="h-4 w-4" />
                    View in Library
                  </button>
                  <button
                    type="button"
                    onClick={handleAddPreviewedToLibrary}
                    data-testid="scan-result-add-button"
                    className="theme-button-primary type-control flex min-h-[44px] items-center justify-center gap-2 px-4"
                  >
                    <Plus className="h-4 w-4" />
                    Add to Library
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleAddPreviewedToLibrary}
                  data-testid="scan-result-add-button"
                  className="theme-button-primary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4"
                >
                  <Plus className="h-4 w-4" />
                  Add to Library
                </button>
              )}
              <button
                type="button"
                onClick={() => void startCamera()}
                data-testid="scan-result-scan-another-button"
                className="theme-button-secondary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4"
              >
                <Camera className="h-4 w-4" />
                Scan another
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() =>
                  onOpenManualBook({
                    initialIsbn: lookupMiss!.isbn13,
                    reasonMessage:
                      lookupMiss!.reason === 'not_found'
                        ? `No catalog match found for ISBN ${lookupMiss!.isbn13}. Enter details manually.`
                        : 'Online book catalogs are unreachable right now. Enter details manually.',
                  })
                }
                data-testid="scan-lookup-miss-manual-button"
                className="theme-button-secondary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4"
              >
                <BookPlus className="h-4 w-4" />
                Add Manually
              </button>
              <button
                type="button"
                onClick={() => void startCamera()}
                data-testid="scan-result-scan-another-button"
                className="theme-button-primary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4"
              >
                <Camera className="h-4 w-4" />
                Scan another
              </button>
            </>
          )}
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
          className="type-control inline-flex min-h-[44px] items-center gap-1 rounded-[var(--theme-radius-button)] px-3 font-medium text-[var(--theme-text-secondary)] transition-colors hover:bg-[var(--theme-bg-elevated)] hover:text-[var(--theme-text-primary)]"
        >
          <Plus className="h-4 w-4" strokeWidth={2.2} />
          <span>ISBN</span>
        </button>
        <span className="h-4 w-px bg-[var(--theme-border-subtle)]" aria-hidden="true" />
        <button
          type="button"
          onClick={() => {
            stopCamera();
            onOpenManualBook({});
          }}
          data-testid="scan-add-manual-button"
          className="type-control inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--theme-radius-button)] px-3 font-medium text-[var(--theme-text-secondary)] transition-colors hover:bg-[var(--theme-bg-elevated)] hover:text-[var(--theme-text-primary)]"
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
              className="type-overline mb-1.5 block text-[var(--theme-text-muted)]"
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
              className="theme-input type-body min-h-[44px] w-full px-3"
            />
          </div>
          {manualError && (
            <p
              className="type-caption font-medium text-[var(--theme-danger)]"
              data-testid="scan-error"
            >
              {manualError}
            </p>
          )}
          <button
            type="submit"
            disabled={isLookingUp}
            data-testid="manual-isbn-submit"
            className="theme-button-primary type-control min-h-[44px] w-full px-4 disabled:opacity-50"
          >
            {isLookingUp ? 'Looking up…' : 'Lookup ISBN'}
          </button>
        </form>
      </BottomSheet>
    </div>
  );
};
