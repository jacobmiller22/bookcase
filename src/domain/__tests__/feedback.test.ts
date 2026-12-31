import { describe, expect, it } from 'vitest';
import {
  FEEDBACK_MESSAGE_MAX_LENGTH,
  FEEDBACK_SUMMARY_MAX_LENGTH,
  isValidFeedbackEmail,
  validateFeedbackDraft,
} from '../feedback';

describe('feedback domain validation', () => {
  it('validates and trims a complete feedback draft', () => {
    const result = validateFeedbackDraft({
      category: 'bug',
      summary: '  Scanner focus  ',
      message: '  Camera takes a few seconds in low light.  ',
      email: '  reader@example.com  ',
      diagnostics: {
        appVersion: '0.34.0',
        buildId: 'abc1234',
        themeId: 'dark-academia',
        environment: 'preview',
      },
    });

    expect(result).toEqual({
      ok: true,
      value: {
        category: 'bug',
        summary: 'Scanner focus',
        message: 'Camera takes a few seconds in low light.',
        email: 'reader@example.com',
        diagnostics: {
          appVersion: '0.34.0',
          buildId: 'abc1234',
          themeId: 'dark-academia',
          environment: 'preview',
        },
      },
    });
  });

  it('allows omitted optional fields and normalizes blank email to null', () => {
    const result = validateFeedbackDraft({
      category: 'feature',
      message: 'Add shelf export',
      email: '   ',
      diagnostics: null,
    });

    expect(result).toEqual({
      ok: true,
      value: {
        category: 'feature',
        summary: '',
        message: 'Add shelf export',
        email: null,
        diagnostics: null,
      },
    });
  });

  it('rejects invalid categories', () => {
    const result = validateFeedbackDraft({
      category: 'spam',
      message: 'Hello',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('INVALID_FEEDBACK_CATEGORY');
    }
  });

  it('rejects blank or oversized message and summary', () => {
    const blankMsg = validateFeedbackDraft({
      category: 'general',
      message: '   \n  ',
    });
    expect(blankMsg.ok).toBe(false);
    if (!blankMsg.ok) {
      expect(blankMsg.code).toBe('INVALID_FEEDBACK_MESSAGE');
    }

    const longMsg = validateFeedbackDraft({
      category: 'general',
      message: 'a'.repeat(FEEDBACK_MESSAGE_MAX_LENGTH + 1),
    });
    expect(longMsg.ok).toBe(false);
    if (!longMsg.ok) {
      expect(longMsg.code).toBe('INVALID_FEEDBACK_MESSAGE');
    }

    const longSummary = validateFeedbackDraft({
      category: 'general',
      summary: 's'.repeat(FEEDBACK_SUMMARY_MAX_LENGTH + 1),
      message: 'Valid message',
    });
    expect(longSummary.ok).toBe(false);
    if (!longSummary.ok) {
      expect(longSummary.code).toBe('INVALID_FEEDBACK_SUMMARY');
    }
  });

  it('rejects invalid emails and invalid diagnostics', () => {
    expect(isValidFeedbackEmail('not-an-email')).toBe(false);
    expect(isValidFeedbackEmail('a@b.co')).toBe(true);

    const badEmail = validateFeedbackDraft({
      category: 'general',
      message: 'Hello',
      email: 'not-an-email',
    });
    expect(badEmail.ok).toBe(false);
    if (!badEmail.ok) {
      expect(badEmail.code).toBe('INVALID_FEEDBACK_EMAIL');
    }

    const badDiagnostics = validateFeedbackDraft({
      category: 'general',
      message: 'Hello',
      diagnostics: {
        appVersion: '0.34.0',
        buildId: 'abc1234',
        themeId: 'unknown-theme',
        environment: 'preview',
      },
    });
    expect(badDiagnostics.ok).toBe(false);
    if (!badDiagnostics.ok) {
      expect(badDiagnostics.code).toBe('INVALID_FEEDBACK_DIAGNOSTICS');
    }
  });
});
