// The review form's rules, the same ones submit_review() enforces
// (migration review_link): a rating from 1 to 5, text of 1 to 2000
// characters once trimmed, and an optional name of up to 60.
export const REVIEW_TEXT_MAX_LENGTH = 2000;
export const DISPLAY_NAME_MAX_LENGTH = 60;

export interface ReviewFormInput {
  rating: number | null;
  text: string;
  displayName: string;
}

export type ReviewFormErrors = Partial<Record<keyof ReviewFormInput, string>>;

export function validateReviewForm(input: ReviewFormInput): ReviewFormErrors {
  const errors: ReviewFormErrors = {};
  if (input.rating === null || !Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    errors.rating = 'Choose a rating from 1 to 5 stars.';
  }
  const text = input.text.trim();
  if (text.length === 0) {
    errors.text = 'Tell us a little about your event.';
  } else if (text.length > REVIEW_TEXT_MAX_LENGTH) {
    errors.text = `Keep your review to ${REVIEW_TEXT_MAX_LENGTH} characters.`;
  }
  if (input.displayName.trim().replace(/\s+/g, ' ').length > DISPLAY_NAME_MAX_LENGTH) {
    errors.displayName = `Keep your name to ${DISPLAY_NAME_MAX_LENGTH} characters.`;
  }
  return errors;
}
