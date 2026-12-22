import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  DISPLAY_NAME_MAX_LENGTH,
  REVIEW_TEXT_MAX_LENGTH,
  ReviewFormErrors,
  ReviewFormInput,
  validateReviewForm,
} from './review-form';
import { ReviewLinkService, ReviewLinkUnusableError } from './review-link.service';

type ReviewPageState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'unusable' }
  | { status: 'form'; firstName: string | null }
  | { status: 'sent' };

// The public review page (issue #42), opened from the link in the
// review_request email: /review/<token>. It shows only the Customer's
// first name, or a neutral greeting, and one "no longer valid" state for
// every link that cannot be used. Loaded as its own chunk.
@Component({
  selector: 'app-review',
  imports: [FormsModule, RouterLink],
  templateUrl: './review.component.html',
  styleUrl: './review.component.css',
})
export class ReviewComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly reviewLinkService = inject(ReviewLinkService);
  private readonly token = this.route.snapshot.paramMap.get('token') ?? '';

  readonly ratings = [1, 2, 3, 4, 5];
  readonly textMaxLength = REVIEW_TEXT_MAX_LENGTH;
  readonly nameMaxLength = DISPLAY_NAME_MAX_LENGTH;
  readonly state = signal<ReviewPageState>({ status: 'loading' });
  readonly errors = signal<ReviewFormErrors>({});
  readonly submitError = signal<string | null>(null);
  readonly sending = signal(false);

  form: ReviewFormInput = { rating: null, text: '', displayName: '' };

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.state.set({ status: 'loading' });
    try {
      const greeting = await this.reviewLinkService.greeting(this.token);
      this.state.set(greeting ? { status: 'form', firstName: greeting.firstName } : { status: 'unusable' });
    } catch {
      this.state.set({ status: 'error' });
    }
  }

  async onSubmit(): Promise<void> {
    if (this.sending()) {
      return;
    }
    this.submitError.set(null);
    const errors = validateReviewForm(this.form);
    this.errors.set(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }
    this.sending.set(true);
    try {
      await this.reviewLinkService.submit(this.token, this.form);
      this.state.set({ status: 'sent' });
    } catch (err) {
      if (err instanceof ReviewLinkUnusableError) {
        this.state.set({ status: 'unusable' });
      } else {
        this.submitError.set('Something went wrong sending your review. Please try again.');
      }
    } finally {
      this.sending.set(false);
    }
  }
}
