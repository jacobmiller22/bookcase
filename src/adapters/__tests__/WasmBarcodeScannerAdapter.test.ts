import { describe, expect, it } from 'vitest';
import {
  IsbnFrameConsensus,
  MAX_MISSED_CANDIDATE_FRAMES,
  REQUIRED_ISBN_CONFIRMATIONS,
  extractDetectedCodes,
  pickCandidateIsbn,
  pickFirstValidIsbn,
  resolveScannerFormats,
} from '../scanner/WasmBarcodeScannerAdapter';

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

describe('pickCandidateIsbn', () => {
  it('returns valid ISBN-13 for valid ISBN-13 and ISBN-10 inputs', () => {
    expect(pickCandidateIsbn(['9780143127741'])).toEqual({
      kind: 'valid',
      value: '9780143127741',
    });
    expect(pickCandidateIsbn(['1449373321'])).toEqual({
      kind: 'valid',
      value: '9781449373320',
    });
  });

  it('returns unverified candidate for 13-digit or 10-char ISBN-like reads with bad checksum', () => {
    expect(pickCandidateIsbn(['9780143127749'])).toEqual({
      kind: 'unverified',
      value: '9780143127749',
    });
    expect(pickCandidateIsbn(['1449373329'])).toEqual({
      kind: 'unverified',
      value: '1449373329',
    });
  });

  it('ignores 5-digit price add-ons and unrelated strings', () => {
    expect(pickCandidateIsbn(['52495', 'not-an-isbn', '12345'])).toBeNull();
  });
});

describe('IsbnFrameConsensus', () => {
  it('emits low-confidence candidate before confirming on the required frame count', () => {
    const consensus = new IsbnFrameConsensus();

    const f1 = consensus.observeFrame(['9780143127741']);
    expect(f1).toEqual({
      confirmedIsbn: null,
      candidate: {
        rawValue: '9780143127741',
        confirmations: 1,
        requiredConfirmations: REQUIRED_ISBN_CONFIRMATIONS,
      },
      candidateChanged: true,
    });

    const f2 = consensus.observeFrame(['9780143127741']);
    expect(f2).toEqual({
      confirmedIsbn: null,
      candidate: {
        rawValue: '9780143127741',
        confirmations: 2,
        requiredConfirmations: REQUIRED_ISBN_CONFIRMATIONS,
      },
      candidateChanged: true,
    });

    const f3 = consensus.observeFrame(['9780143127741']);
    expect(f3).toEqual({
      confirmedIsbn: '9780143127741',
      candidate: {
        rawValue: '9780143127741',
        confirmations: 3,
        requiredConfirmations: REQUIRED_ISBN_CONFIRMATIONS,
      },
      candidateChanged: true,
    });
  });

  it('emits unverified candidate with 0 confirmations and never confirms', () => {
    const consensus = new IsbnFrameConsensus();
    for (let i = 0; i < 5; i += 1) {
      const obs = consensus.observeFrame(['9780143127749']);
      expect(obs.confirmedIsbn).toBeNull();
      expect(obs.candidate).toEqual({
        rawValue: '9780143127749',
        confirmations: 0,
        requiredConfirmations: REQUIRED_ISBN_CONFIRMATIONS,
      });
    }
  });

  it('resets confirmation count when a different valid ISBN appears', () => {
    const consensus = new IsbnFrameConsensus();
    consensus.observeFrame(['9780143127741']);
    consensus.observeFrame(['9780143127741']);

    const switched = consensus.observeFrame(['9781449373320']);
    expect(switched.confirmedIsbn).toBeNull();
    expect(switched.candidate).toEqual({
      rawValue: '9781449373320',
      confirmations: 1,
      requiredConfirmations: REQUIRED_ISBN_CONFIRMATIONS,
    });
    expect(switched.candidateChanged).toBe(true);
  });

  it('preserves candidate across transient empty frames and clears after maxMissedFrames', () => {
    const consensus = new IsbnFrameConsensus();
    consensus.observeFrame(['9780143127741']);

    for (let i = 0; i < MAX_MISSED_CANDIDATE_FRAMES - 1; i += 1) {
      const miss = consensus.observeFrame([]);
      expect(miss.confirmedIsbn).toBeNull();
      expect(miss.candidate?.rawValue).toBe('9780143127741');
      expect(miss.candidateChanged).toBe(false);
    }

    const cleared = consensus.observeFrame([]);
    expect(cleared).toEqual({
      confirmedIsbn: null,
      candidate: null,
      candidateChanged: true,
    });
  });
});

describe('resolveScannerFormats & extractDetectedCodes', () => {
  it('resolves expected BarcodeDetector formats per mode', () => {
    expect(resolveScannerFormats('isbn')).toEqual(['ean_13', 'ean_8', 'upc_a']);
    expect(resolveScannerFormats('qr')).toEqual(['qr_code']);
    expect(resolveScannerFormats('isbn_and_qr')).toEqual([
      'ean_13',
      'ean_8',
      'upc_a',
      'qr_code',
    ]);
  });

  it('separates QR payloads from ISBN/linear barcodes and trims empty values', () => {
    expect(
      extractDetectedCodes([
        { format: 'qr_code', rawValue: '  https://bookcase.jacobmiller22.com/u/alice  ' },
        { format: 'qr_code_model_2', rawValue: '/u/bob_private' },
        { format: 'ean_13', rawValue: '9780143127741' },
        { format: 'qr_code', rawValue: '   ' },
        { format: 'ean_13', rawValue: null },
      ]),
    ).toEqual({
      qrValues: [
        'https://bookcase.jacobmiller22.com/u/alice',
        '/u/bob_private',
      ],
      isbnValues: ['9780143127741'],
    });
  });
});
