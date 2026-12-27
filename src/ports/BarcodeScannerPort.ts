export interface ScannerError {
  readonly code: 'PERMISSION_DENIED' | 'UNSUPPORTED' | 'INSECURE_CONTEXT' | 'CAMERA_ERROR';
  readonly message: string;
}

export interface ScannerSession {
  stop(): void;
}

export interface BarcodeScanCandidate {
  readonly rawValue: string;
  readonly confirmations: number;
  readonly requiredConfirmations: number;
}

export interface BarcodeScannerCallbacks {
  onBarcode(rawValue: string): void;
  onCandidate?(candidate: BarcodeScanCandidate | null): void;
  onError(error: ScannerError): void;
}

export interface BarcodeScannerPort {
  isSupported(): boolean;
  start(videoElement: HTMLVideoElement, callbacks: BarcodeScannerCallbacks): Promise<ScannerSession>;
}
