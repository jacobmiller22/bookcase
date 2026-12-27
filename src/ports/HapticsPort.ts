export interface HapticsPort {
  unlock(): void;
  triggerScanSuccess(): void;
  triggerScanWarning(): void;
}
