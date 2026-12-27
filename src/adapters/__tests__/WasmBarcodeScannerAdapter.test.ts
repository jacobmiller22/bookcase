import { describe, expect, it } from 'vitest';
import { PER_CODE_COOLDOWN_MS, ScanCooldownTracker } from '../scanner/WasmBarcodeScannerAdapter';

describe('ScanCooldownTracker', () => {
  it('emits on first detection and suppresses continuous detections while held in frame', () => {
    const tracker = new ScanCooldownTracker(PER_CODE_COOLDOWN_MS);

    expect(tracker.shouldEmit('9780143127741', 0)).toBe(true);
    expect(tracker.shouldEmit('9780143127741', 150)).toBe(false);
    expect(tracker.shouldEmit('9780143127741', 1000)).toBe(false);
    expect(tracker.shouldEmit('9780143127741', 2400)).toBe(false);
    expect(tracker.shouldEmit('9780143127741', 3000)).toBe(false);
    expect(tracker.shouldEmit('9780143127741', 5000)).toBe(false);
  });

  it('allows re-emission only after >= cooldownMs of absence from frame', () => {
    const tracker = new ScanCooldownTracker(2500);

    expect(tracker.shouldEmit('9780143127741', 0)).toBe(true);
    expect(tracker.shouldEmit('9780143127741', 2000)).toBe(false);
    expect(tracker.shouldEmit('9780143127741', 4499)).toBe(false);
    // Absent from t=4499 until t=7000 (2501ms gap) -> emits again
    expect(tracker.shouldEmit('9780143127741', 7000)).toBe(true);
  });

  it('deduplicates ISBN-10 and ISBN-13 representations of the same book', () => {
    const tracker = new ScanCooldownTracker(2500);

    // 1449373321 is the ISBN-10 for 9781449373320
    expect(tracker.shouldEmit('9781449373320', 0)).toBe(true);
    expect(tracker.shouldEmit('1449373321', 500)).toBe(false);
  });
});
