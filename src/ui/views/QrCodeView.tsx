import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Check,
  Copy,
  Globe,
  Lock,
  QrCode,
  RotateCcw,
  ScanLine,
  Share2,
  UserCheck,
} from 'lucide-react';
import {
  useAuth,
  useBarcodeScanner,
  useHaptics,
  useThemeId,
} from '../../composition/AppContext';
import { validateHandle } from '../../domain/auth';
import {
  buildProfileUrl,
  parseProfileHandleFromQrPayload,
} from '../../domain/social';
import type { ScannerError, ScannerSession } from '../../ports/BarcodeScannerPort';
import { ProfileQrCode } from '../components/ProfileQrCode';
import { getThemeVisuals } from '../themes/themeVisuals';

export type QrCodeViewMode = 'my-code' | 'scan';

interface QrCodeViewProps {
  readonly isScannerPaused: boolean;
  readonly onOpenProfile: (handle: string) => void;
  readonly onOpenSettings: () => void;
  readonly onShowToast?: (message: string) => void;
}

const INVALID_QR_DISPLAY_MS = 3000;
const INVALID_QR_WARNING_COOLDOWN_MS = 2500;

export const QrCodeView: React.FC<QrCodeViewProps> = ({
  isScannerPaused,
  onOpenProfile,
  onOpenSettings,
  onShowToast,
}) => {
  const auth = useAuth();
  const barcodeScanner = useBarcodeScanner();
  const haptics = useHaptics();
  const themeId = useThemeId();
  const themeVisuals = getThemeVisuals(themeId);
  const isPixelHud = themeVisuals.scannerReticle === 'pixel-hud';

  const [mode, setMode] = useState<QrCodeViewMode>('my-code');
  const [copiedLink, setCopiedLink] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sessionRef = useRef<ScannerSession | null>(null);
  const startRequestIdRef = useRef(0);
  const isProcessingRef = useRef(false);
  const isPausedRef = useRef(isScannerPaused);
  const lastInvalidWarningRef = useRef<{ payload: string; at: number } | null>(
    null,
  );
  const invalidTimerRef = useRef<number | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [scannerError, setScannerError] = useState<ScannerError | null>(null);
  const [invalidQrMessage, setInvalidQrMessage] = useState<string | null>(null);

  const [manualInput, setManualInput] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    isPausedRef.current = isScannerPaused;
  }, [isScannerPaused]);

  const clearInvalidQrBanner = useCallback(() => {
    if (invalidTimerRef.current !== null) {
      window.clearTimeout(invalidTimerRef.current);
      invalidTimerRef.current = null;
    }
    setInvalidQrMessage(null);
  }, []);

  const stopCamera = useCallback(() => {
    startRequestIdRef.current += 1;
    sessionRef.current?.stop();
    sessionRef.current = null;
    setIsScanning(false);
    setIsStartingCamera(false);
  }, []);

  const handleDetectedQr = useCallback(
    (rawValue: string) => {
      if (isPausedRef.current || isProcessingRef.current) {
        return;
      }

      const currentOrigin =
        typeof window !== 'undefined' ? window.location.origin : undefined;
      const handle = parseProfileHandleFromQrPayload(rawValue, currentOrigin);
      if (handle) {
        isProcessingRef.current = true;
        clearInvalidQrBanner();
        stopCamera();
        haptics.triggerScanSuccess();
        onOpenProfile(handle);
        isProcessingRef.current = false;
        return;
      }

      const now = Date.now();
      const last = lastInvalidWarningRef.current;
      if (
        !last ||
        last.payload !== rawValue ||
        now - last.at >= INVALID_QR_WARNING_COOLDOWN_MS
      ) {
        lastInvalidWarningRef.current = { payload: rawValue, at: now };
        haptics.triggerScanWarning();
      }
      setInvalidQrMessage('Not a Bookcase profile QR code');
      if (invalidTimerRef.current !== null) {
        window.clearTimeout(invalidTimerRef.current);
      }
      invalidTimerRef.current = window.setTimeout(() => {
        setInvalidQrMessage(null);
        invalidTimerRef.current = null;
      }, INVALID_QR_DISPLAY_MS);
    },
    [clearInvalidQrBanner, haptics, onOpenProfile, stopCamera],
  );

  const handleDetectedQrRef = useRef<(rawValue: string) => void>(() => {});
  useEffect(() => {
    handleDetectedQrRef.current = handleDetectedQr;
  }, [handleDetectedQr]);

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
    clearInvalidQrBanner();

    let didError = false;
    try {
      const session = await barcodeScanner.start(
        videoEl,
        {
          onBarcode: (rawValue) => {
            if (startRequestIdRef.current !== requestId) return;
            handleDetectedQrRef.current(rawValue);
          },
          onQrCode: (rawValue) => {
            if (startRequestIdRef.current !== requestId) return;
            handleDetectedQrRef.current(rawValue);
          },
          onError: (err) => {
            didError = true;
            if (startRequestIdRef.current !== requestId) return;
            setScannerError(err);
            setIsScanning(false);
            setIsStartingCamera(false);
          },
        },
        { mode: 'qr' },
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
          err instanceof Error
            ? err.message
            : 'Unable to start camera viewfinder.',
      });
      setIsScanning(false);
      setIsStartingCamera(false);
    }
  }, [barcodeScanner, clearInvalidQrBanner, haptics]);

  useEffect(() => {
    if (mode !== 'scan') {
      stopCamera();
      clearInvalidQrBanner();
      return;
    }

    void startCamera();
    return () => {
      stopCamera();
      clearInvalidQrBanner();
    };
  }, [mode, startCamera, stopCamera, clearInvalidQrBanner]);

  const ownHandle =
    auth.status === 'signed_in' && !auth.needsOnboarding ? auth.user.handle : null;
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const profileUrl = ownHandle
    ? buildProfileUrl(
        ownHandle,
        typeof window !== 'undefined' ? window.location.origin : undefined,
      )
    : null;
  const displayUrl = profileUrl ? profileUrl.replace(/^https?:\/\//, '') : null;

  const handleCopyLink = async () => {
    if (!profileUrl) return;
    try {
      await navigator.clipboard?.writeText(profileUrl);
      setCopiedLink(true);
      onShowToast?.('Profile link copied');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleNativeShare = async () => {
    if (!profileUrl || !ownHandle) return;
    try {
      await navigator.share({
        title: `@${ownHandle} on Bookcase`,
        text: `Follow @${ownHandle} on Bookcase`,
        url: profileUrl,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      await handleCopyLink();
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualInput.trim();
    if (!trimmed) {
      setManualError('Enter a @handle or Bookcase profile link.');
      return;
    }

    const currentOrigin =
      typeof window !== 'undefined' ? window.location.origin : undefined;
    const parsedFromUrl = parseProfileHandleFromQrPayload(
      trimmed,
      currentOrigin,
    );
    if (parsedFromUrl) {
      stopCamera();
      setManualInput('');
      setManualError(null);
      onOpenProfile(parsedFromUrl);
      return;
    }

    if (!trimmed.includes('://') && !trimmed.includes('/')) {
      const handleValidation = validateHandle(trimmed);
      if (handleValidation.ok) {
        stopCamera();
        setManualInput('');
        setManualError(null);
        onOpenProfile(handleValidation.value);
        return;
      }
      setManualError(handleValidation.error);
      return;
    }

    setManualError('Enter a valid @handle or Bookcase profile link.');
  };

  const renderScannerFallback = (err: ScannerError) => {
    let detail = err.message;
    if (err.code === 'INSECURE_CONTEXT') {
      detail =
        'Camera access on iPhone Safari requires HTTPS. Open the HTTPS URL or enter a @handle below.';
    } else if (err.code === 'PERMISSION_DENIED') {
      detail =
        'Camera permission was denied. Allow camera access in Safari settings or enter a @handle below.';
    } else if (err.code === 'UNSUPPORTED') {
      detail =
        'Camera QR scanning is unavailable in this browser. Enter a @handle below.';
    }

    return (
      <div
        className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-[var(--theme-text-primary)]"
        data-testid="qr-scanner-error"
      >
        <AlertCircle className="h-7 w-7 text-[var(--theme-accent-primary)]" />
        <p className="type-caption max-w-xs font-medium text-[var(--theme-text-secondary)]">
          {detail}
        </p>
        <button
          type="button"
          onClick={() => void startCamera()}
          data-testid="qr-camera-toggle-button"
          className="theme-button-primary type-control flex min-h-[44px] items-center gap-2 px-4 active:scale-[0.99]"
        >
          <RotateCcw className="h-4 w-4" />
          Retry Scanning
        </button>
      </div>
    );
  };

  return (
    <div
      className="flex flex-1 flex-col gap-4 bg-[var(--theme-bg-canvas)] p-4 text-[var(--theme-text-primary)]"
      data-testid="qr-code-view"
    >
      <div
        role="group"
        aria-label="QR Code mode"
        data-testid="qr-mode-toggle"
        className="grid grid-cols-2 gap-1 rounded-[var(--theme-radius-panel)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] p-1"
      >
        <button
          type="button"
          onClick={() => setMode('my-code')}
          data-testid="qr-mode-my-code"
          aria-pressed={mode === 'my-code'}
          className={`type-control-sm flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--theme-radius-button)] border px-3 transition-colors ${
            mode === 'my-code'
              ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)] shadow-[var(--theme-shadow-button)]'
              : 'border-transparent bg-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
          }`}
        >
          <QrCode className="h-3.5 w-3.5" />
          <span>My Code</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('scan')}
          data-testid="qr-mode-scan"
          aria-pressed={mode === 'scan'}
          className={`type-control-sm flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--theme-radius-button)] border px-3 transition-colors ${
            mode === 'scan'
              ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)] shadow-[var(--theme-shadow-button)]'
              : 'border-transparent bg-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
          }`}
        >
          <ScanLine className="h-3.5 w-3.5" />
          <span>Scan</span>
        </button>
      </div>

      {mode === 'my-code' ? (
        ownHandle && profileUrl && auth.status === 'signed_in' ? (
          <div className="space-y-3">
            <div
              className="theme-panel flex flex-col items-center gap-4 p-5 text-center"
              data-testid="qr-profile-card"
            >
              <div className="flex w-full items-start justify-between gap-2 text-left">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <h2
                    className="type-title truncate text-[var(--theme-text-primary)]"
                    data-testid="qr-profile-display-name"
                  >
                    {auth.user.displayName}
                  </h2>
                  <p
                    className="type-caption font-semibold text-[var(--theme-accent-primary)]"
                    data-testid="qr-profile-handle"
                  >
                    @{ownHandle}
                  </p>
                </div>
                <span
                  data-testid="qr-profile-visibility-pill"
                  className="type-badge inline-flex shrink-0 items-center gap-1 rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2.5 py-1 text-[var(--theme-text-secondary)]"
                >
                  {auth.user.visibility === 'private' ? (
                    <>
                      <Lock className="h-3 w-3" />
                      Private
                    </>
                  ) : (
                    <>
                      <Globe className="h-3 w-3" />
                      Public
                    </>
                  )}
                </span>
              </div>

              <div className="w-full max-w-[240px]">
                <ProfileQrCode
                  value={profileUrl}
                  ariaLabel={`QR code for @${ownHandle}'s Bookcase profile`}
                  className="w-full"
                />
              </div>

              <p className="type-caption max-w-[280px] text-[var(--theme-text-secondary)]">
                {auth.user.visibility === 'private'
                  ? 'Scan with Bookcase or your camera app to request to follow.'
                  : 'Scan with Bookcase or your camera app to view these shelves.'}
              </p>

              <div className="w-full rounded-[var(--theme-radius-input)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-input)] px-3 py-2">
                <p
                  className="type-mono truncate text-[var(--theme-text-secondary)]"
                  data-testid="qr-profile-url"
                >
                  {displayUrl}
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              {canNativeShare ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    data-testid="qr-share-button"
                    className="theme-button-primary type-control flex min-h-[44px] flex-1 items-center justify-center gap-2 px-4"
                  >
                    <Share2 className="h-4 w-4" />
                    Share
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    data-testid="qr-copy-link-button"
                    className="theme-button-secondary type-control flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 px-4"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="h-4 w-4 text-[var(--theme-status-completed)]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        Copy Link
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  data-testid="qr-copy-link-button"
                  className="theme-button-primary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-4 w-4" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      Copy Profile Link
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenProfile(ownHandle)}
                data-testid="qr-open-own-profile"
                className="theme-button-secondary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4"
              >
                <UserCheck className="h-4 w-4" />
                View My Profile
              </button>
            </div>
          </div>
        ) : (
          <div
            className="theme-panel flex flex-col items-center gap-3 p-6 text-center"
            data-testid="qr-signin-prompt"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-[var(--theme-radius-panel)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-accent-primary)]">
              <QrCode className="h-6 w-6" />
            </span>
            <div className="space-y-1">
              <h2 className="type-title text-[var(--theme-text-primary)]">
                {auth.status === 'signed_in'
                  ? 'Finish setting up your handle'
                  : 'Sign in for your QR code'}
              </h2>
              <p className="type-body max-w-xs text-[var(--theme-text-secondary)]">
                {auth.status === 'signed_in'
                  ? 'Choose a @handle in Settings to generate a scannable link to your shelves.'
                  : 'Sign in to get a scannable QR code that links friends straight to your Bookcase profile.'}
              </p>
            </div>
            <div className="mt-1 flex w-full flex-col gap-2">
              <button
                type="button"
                onClick={onOpenSettings}
                data-testid="qr-open-settings-button"
                className="theme-button-primary type-control flex min-h-[44px] w-full items-center justify-center px-4"
              >
                Go to Settings
              </button>
              <button
                type="button"
                onClick={() => setMode('scan')}
                data-testid="qr-switch-to-scan-button"
                className="theme-button-secondary type-control flex min-h-[44px] w-full items-center justify-center gap-2 px-4"
              >
                <ScanLine className="h-4 w-4" />
                Scan a Friend&apos;s QR Code
              </button>
            </div>
          </div>
        )
      ) : (
        <div className="space-y-4">
          <div
            data-testid="qr-scanner-viewfinder"
            className="relative mx-auto aspect-square w-full max-w-[320px] overflow-hidden rounded-[var(--theme-radius-panel)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-input)]"
          >
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              data-testid="qr-scanner-video"
              className={
                isScanning
                  ? 'absolute inset-0 h-full w-full object-cover opacity-100'
                  : 'pointer-events-none absolute inset-0 h-0 w-0 opacity-0'
              }
            />

            {isScanning && (
              <>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-10">
                  {isPixelHud ? (
                    <div
                      data-testid="qr-reticle-pixel-hud"
                      className="relative flex h-[168px] w-[168px] items-center justify-center overflow-hidden rounded-[2px] border-2 border-[var(--theme-status-completed)] shadow-[0_0_0_9999px_rgba(12,8,22,0.55)]"
                    >
                      <div
                        aria-hidden="true"
                        className="theme-ambient-anim absolute inset-x-0 top-0 h-0.5 bg-[var(--theme-accent-secondary)] shadow-[0_0_8px_var(--theme-accent-secondary)]"
                        style={{
                          animation:
                            'pixel-scan-beam 1.8s steps(6, end) infinite',
                        }}
                      />
                      <QrCode className="h-12 w-12 text-[var(--theme-text-primary)]/35" />
                    </div>
                  ) : (
                    <div
                      data-testid="qr-reticle-optical-brass"
                      className="relative flex h-[168px] w-[168px] items-center justify-center rounded-xl border-2 border-[var(--theme-status-completed)]/90 shadow-[0_0_0_9999px_rgba(10,6,4,0.48)]"
                    >
                      <span className="absolute -left-0.5 -top-0.5 h-3.5 w-3.5 rounded-tl-lg border-l-2 border-t-2 border-[var(--theme-accent-primary)]" />
                      <span className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-tr-lg border-r-2 border-t-2 border-[var(--theme-accent-primary)]" />
                      <span className="absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 rounded-bl-lg border-b-2 border-l-2 border-[var(--theme-accent-primary)]" />
                      <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-br-lg border-b-2 border-r-2 border-[var(--theme-accent-primary)]" />
                      <QrCode className="h-12 w-12 text-[var(--theme-text-primary)]/35" />
                    </div>
                  )}
                </div>

                {invalidQrMessage && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-14 flex justify-center px-3">
                    <div
                      className="theme-panel type-caption flex items-center gap-1.5 rounded-[var(--theme-radius-pill)] border-[var(--theme-danger)]/50 px-3 py-1 font-medium text-[var(--theme-danger)] backdrop-blur-md"
                      data-testid="qr-invalid-code"
                    >
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{invalidQrMessage}</span>
                    </div>
                  </div>
                )}

                <div className="absolute inset-x-0 bottom-2.5 flex justify-center">
                  <button
                    type="button"
                    onClick={stopCamera}
                    data-testid="qr-camera-toggle-button"
                    className="theme-button-secondary type-control-sm flex min-h-[40px] items-center gap-2 rounded-[var(--theme-radius-pill)] px-4 backdrop-blur-md"
                  >
                    <CameraOff className="h-3.5 w-3.5" />
                    Stop Scanning
                  </button>
                </div>
              </>
            )}

            {!isScanning && (
              <div className="absolute inset-0 flex items-center justify-center">
                {scannerError ? (
                  renderScannerFallback(scannerError)
                ) : isStartingCamera ? (
                  <div
                    className="flex flex-col items-center gap-3 px-6 text-center"
                    data-testid="qr-scanner-starting"
                  >
                    <div className="theme-card p-3">
                      <QrCode className="h-10 w-10 text-[var(--theme-text-muted)]" />
                    </div>
                    <p className="type-caption font-medium text-[var(--theme-text-secondary)]">
                      Starting camera…
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3.5 px-6 text-center">
                    <div className="theme-card p-3">
                      <QrCode className="h-10 w-10 text-[var(--theme-text-muted)]" />
                    </div>
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      data-testid="qr-camera-toggle-button"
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

          <p className="type-caption text-center text-[var(--theme-text-secondary)]">
            Point at a friend&apos;s Bookcase QR code to open their profile.
          </p>

          <div className="theme-panel p-4">
            <form
              onSubmit={handleManualSubmit}
              className="space-y-3"
              data-testid="qr-manual-form"
            >
              <div>
                <label
                  htmlFor="qr-manual-input"
                  className="type-overline mb-1.5 block text-[var(--theme-text-muted)]"
                >
                  @handle or Profile Link
                </label>
                <input
                  id="qr-manual-input"
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={manualInput}
                  onChange={(e) => {
                    setManualInput(e.target.value);
                    setManualError(null);
                  }}
                  placeholder="e.g. @alice or bookcase.jacobmiller22.com/u/alice"
                  data-testid="qr-manual-input"
                  className="theme-input type-body min-h-[44px] w-full px-3"
                />
              </div>
              {manualError && (
                <p
                  className="type-caption font-medium text-[var(--theme-danger)]"
                  data-testid="qr-manual-error"
                >
                  {manualError}
                </p>
              )}
              <button
                type="submit"
                data-testid="qr-manual-submit"
                className="theme-button-primary type-control min-h-[44px] w-full px-4"
              >
                Open Profile
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
