import { Component, OnInit, inject, signal } from '@angular/core';
import { AdminReview, AdminReviewsService, ReviewStatus } from '../data/admin-reviews.service';

type ReviewsState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; reviews: AdminReview[] };

// The moderation queue (docs/spec.md §4): Content Writer and Admin approve
// or reject each Review; approved ones show on the storefront.
@Component({
  selector: 'app-admin-reviews',
  imports: [],
  templateUrl: './reviews.component.html',
  styleUrl: './reviews.component.css',
})
export class ReviewsComponent implements OnInit {
  private readonly reviewsService = inject(AdminReviewsService);

  readonly state = signal<ReviewsState>({ status: 'loading' });
  // The Review whose last change failed, by id, with what to tell the user.
  readonly rowError = signal<{ id: string; message: string } | null>(null);

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.state.set({ status: 'loading' });
    try {
      this.state.set({ status: 'ready', reviews: await this.reviewsService.list() });
    } catch {
      this.state.set({ status: 'error' });
    }
  }

  approve(review: AdminReview): Promise<void> {
    return this.setStatus(review, 'approved');
  }

  reject(review: AdminReview): Promise<void> {
    return this.setStatus(review, 'rejected');
  }

  private async setStatus(review: AdminReview, status: ReviewStatus): Promise<void> {
    this.rowError.set(null);
    try {
      await this.reviewsService.setStatus(review.id, status);
      this.state.update((current) =>
        current.status === 'ready'
          ? { status: 'ready', reviews: current.reviews.map((row) => (row.id === review.id ? { ...row, status } : row)) }
          : current,
      );
    } catch {
      const action = status === 'approved' ? 'approve' : 'reject';
      this.rowError.set({ id: review.id, message: `Could not ${action} this review. Try again.` });
    }
  }
}
