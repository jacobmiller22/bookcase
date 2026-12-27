export interface ScannerError {
  readonly code: 'PERMISSION_DENIED' | 'UNSUPPORTED' | 'INSECURE_CONTEXT' | 'CAMERA_ERROR';
  readonly message: string;
}

export interface ScannerSession {
  stop(): void;
}

export interface BarcodeScannerCallbacks {
  onBarcode(rawValue: string): void;
  onError(error: ScannerError): void;
}

export interface BarcodeScannerPort {
  isSupported(): boolean;
  start(videoElement: HTMLVideoElement, callbacks: BarcodeScannerCallbacks): Promise<ScannerSession>;
}
