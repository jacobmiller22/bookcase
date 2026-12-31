import { isThemeId, type ThemeId } from './themes';

export const FEEDBACK_CATEGORIES = ['bug', 'feature', 'general'] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_ENVIRONMENTS = ['preview', 'production'] as const;
export type FeedbackEnvironment = (typeof FEEDBACK_ENVIRONMENTS)[number];

export const FEEDBACK_SUMMARY_MAX_LENGTH = 120;
export const FEEDBACK_MESSAGE_MAX_LENGTH = 2000;
export const FEEDBACK_EMAIL_MAX_LENGTH = 254;
export const FEEDBACK_VERSION_MAX_LENGTH = 64;
export const FEEDBACK_BUILD_ID_MAX_LENGTH = 64;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface FeedbackDiagnostics {
  readonly appVersion: string;
  readonly buildId: string;
  readonly themeId: ThemeId;
  readonly environment: FeedbackEnvironment;
}

export interface FeedbackDraft {
  readonly category: FeedbackCategory;
  readonly summary: string;
  readonly message: string;
  readonly email: string | null;
  readonly diagnostics: FeedbackDiagnostics | null;
}

export interface FeedbackSubmissionReceipt extends FeedbackDraft {
  readonly id: string;
  readonly createdAt: string;
}

export type FeedbackValidationErrorCode =
  | 'INVALID_FEEDBACK_CATEGORY'
  | 'INVALID_FEEDBACK_SUMMARY'
  | 'INVALID_FEEDBACK_MESSAGE'
  | 'INVALID_FEEDBACK_EMAIL'
  | 'INVALID_FEEDBACK_DIAGNOSTICS';

export type FeedbackValidationResult =
  | { readonly ok: true; readonly value: FeedbackDraft }
  | {
      readonly ok: false;
      readonly code: FeedbackValidationErrorCode;
      readonly message: string;
    };

export function isFeedbackCategory(value: unknown): value is FeedbackCategory {
  return (
    typeof value === 'string' &&
    (FEEDBACK_CATEGORIES as readonly string[]).includes(value)
  );
}

export function isFeedbackEnvironment(
  value: unknown,
): value is FeedbackEnvironment {
  return (
    typeof value === 'string' &&
    (FEEDBACK_ENVIRONMENTS as readonly string[]).includes(value)
  );
}

export function isValidFeedbackEmail(email: string): boolean {
  const trimmed = email.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= FEEDBACK_EMAIL_MAX_LENGTH &&
    EMAIL_PATTERN.test(trimmed)
  );
}

function validateDiagnostics(
  raw: unknown,
):
  | { readonly ok: true; readonly value: FeedbackDiagnostics | null }
  | { readonly ok: false; readonly message: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, message: 'diagnostics must be an object or null' };
  }

  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.appVersion !== 'string' ||
    obj.appVersion.trim().length === 0 ||
    obj.appVersion.trim().length > FEEDBACK_VERSION_MAX_LENGTH
  ) {
    return {
      ok: false,
      message: `diagnostics.appVersion must be a non-empty string of at most ${FEEDBACK_VERSION_MAX_LENGTH} characters`,
    };
  }

  if (
    typeof obj.buildId !== 'string' ||
    obj.buildId.trim().length === 0 ||
    obj.buildId.trim().length > FEEDBACK_BUILD_ID_MAX_LENGTH
  ) {
    return {
      ok: false,
      message: `diagnostics.buildId must be a non-empty string of at most ${FEEDBACK_BUILD_ID_MAX_LENGTH} characters`,
    };
  }

  if (!isThemeId(obj.themeId)) {
    return { ok: false, message: 'diagnostics.themeId is invalid' };
  }

  if (!isFeedbackEnvironment(obj.environment)) {
    return { ok: false, message: 'diagnostics.environment is invalid' };
  }

  return {
    ok: true,
    value: {
      appVersion: obj.appVersion.trim(),
      buildId: obj.buildId.trim(),
      themeId: obj.themeId,
      environment: obj.environment,
    },
  };
}

export function validateFeedbackDraft(input: {
  readonly category: unknown;
  readonly summary?: unknown;
  readonly message: unknown;
  readonly email?: unknown;
  readonly diagnostics?: unknown;
}): FeedbackValidationResult {
  if (!isFeedbackCategory(input.category)) {
    return {
      ok: false,
      code: 'INVALID_FEEDBACK_CATEGORY',
      message: 'category must be one of: bug, feature, general',
    };
  }

  let summary = '';
  if (input.summary !== undefined && input.summary !== null) {
    if (typeof input.summary !== 'string') {
      return {
        ok: false,
        code: 'INVALID_FEEDBACK_SUMMARY',
        message: 'summary must be a string',
      };
    }
    summary = input.summary.trim();
    if (summary.length > FEEDBACK_SUMMARY_MAX_LENGTH) {
      return {
        ok: false,
        code: 'INVALID_FEEDBACK_SUMMARY',
        message: `summary must be at most ${FEEDBACK_SUMMARY_MAX_LENGTH} characters`,
      };
    }
  }

  if (typeof input.message !== 'string') {
    return {
      ok: false,
      code: 'INVALID_FEEDBACK_MESSAGE',
      message: 'Please enter your feedback details before submitting.',
    };
  }
  const message = input.message.trim();
  if (message.length === 0) {
    return {
      ok: false,
      code: 'INVALID_FEEDBACK_MESSAGE',
      message: 'Please enter your feedback details before submitting.',
    };
  }
  if (message.length > FEEDBACK_MESSAGE_MAX_LENGTH) {
    return {
      ok: false,
      code: 'INVALID_FEEDBACK_MESSAGE',
      message: `message must be at most ${FEEDBACK_MESSAGE_MAX_LENGTH} characters`,
    };
  }

  let email: string | null = null;
  if (input.email !== undefined && input.email !== null) {
    if (typeof input.email !== 'string') {
      return {
        ok: false,
        code: 'INVALID_FEEDBACK_EMAIL',
        message: 'email must be a string or null',
      };
    }
    const trimmedEmail = input.email.trim();
    if (trimmedEmail.length > 0) {
      if (!isValidFeedbackEmail(trimmedEmail)) {
        return {
          ok: false,
          code: 'INVALID_FEEDBACK_EMAIL',
          message: 'Please enter a valid email address, or leave it blank.',
        };
      }
      email = trimmedEmail;
    }
  }

  const diagnosticsResult = validateDiagnostics(input.diagnostics);
  if (!diagnosticsResult.ok) {
    return {
      ok: false,
      code: 'INVALID_FEEDBACK_DIAGNOSTICS',
      message: diagnosticsResult.message,
    };
  }

  return {
    ok: true,
    value: {
      category: input.category,
      summary,
      message,
      email,
      diagnostics: diagnosticsResult.value,
    },
  };
}
