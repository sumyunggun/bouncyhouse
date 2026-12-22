import { DISPLAY_NAME_MAX_LENGTH, REVIEW_TEXT_MAX_LENGTH, validateReviewForm } from './review-form';

describe('validateReviewForm', () => {
  const valid = { rating: 5, text: 'Great day', displayName: '' };

  it('accepts a rating, some text and no name', () => {
    expect(validateReviewForm(valid)).toEqual({});
  });

  for (const rating of [null, 0, 6, 2.5]) {
    it(`refuses a rating of ${rating}`, () => {
      expect(validateReviewForm({ ...valid, rating })).toEqual({ rating: 'Choose a rating from 1 to 5 stars.' });
    });
  }

  it('refuses blank text', () => {
    expect(validateReviewForm({ ...valid, text: '   ' })).toEqual({ text: 'Tell us a little about your event.' });
  });

  it('accepts text at the limit once trimmed and refuses one character more', () => {
    expect(validateReviewForm({ ...valid, text: `  ${'x'.repeat(REVIEW_TEXT_MAX_LENGTH)}  ` })).toEqual({});
    expect(validateReviewForm({ ...valid, text: 'x'.repeat(REVIEW_TEXT_MAX_LENGTH + 1) }).text).toBeDefined();
  });

  it('accepts a name at the limit and refuses one character more', () => {
    expect(validateReviewForm({ ...valid, displayName: 'n'.repeat(DISPLAY_NAME_MAX_LENGTH) })).toEqual({});
    expect(validateReviewForm({ ...valid, displayName: 'n'.repeat(DISPLAY_NAME_MAX_LENGTH + 1) }).displayName).toBeDefined();
  });

  it('counts runs of spaces in a name as one, as the database does', () => {
    expect(validateReviewForm({ ...valid, displayName: `${'n'.repeat(30)}      ${'n'.repeat(29)}` })).toEqual({});
  });
});
