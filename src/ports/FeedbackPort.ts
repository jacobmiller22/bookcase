import type {
  FeedbackDraft,
  FeedbackSubmissionReceipt,
} from '../domain/feedback';

export interface FeedbackPort {
  submitFeedback(draft: FeedbackDraft): Promise<FeedbackSubmissionReceipt>;
}
