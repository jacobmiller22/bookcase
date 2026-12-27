import { describe, expect, it } from 'vitest';
import { pickFirstValidIsbn } from '../scanner/WasmBarcodeScannerAdapter';

describe('pickFirstValidIsbn', () => {
  it('returns the normalized ISBN-13 for a valid EAN-13 barcode', () => {
    expect(pickFirstValidIsbn(['9780143127741'])).toBe('9780143127741');
  });

  it('skips non-ISBN barcodes in the same frame and returns the valid ISBN-13', () => {
    expect(pickFirstValidIsbn(['52495', 'not-an-isbn', '9780143127741'])).toBe(
      '9780143127741',
    );
  });

  it('converts valid ISBN-10 to ISBN-13 and returns null when no valid ISBN is present', () => {
    expect(pickFirstValidIsbn(['1449373321'])).toBe('9781449373320');
    expect(pickFirstValidIsbn(['52495', '12345'])).toBeNull();
  });
});
