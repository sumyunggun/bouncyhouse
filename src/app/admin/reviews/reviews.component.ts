import { Component } from '@angular/core';
import { ReviewRow, SAMPLE_REVIEWS } from '../../core/reviews.data';

// Approve/Reject are stubbed — no Supabase mutation yet this phase. Each
// instance works on its own copy of the sample rows so the shared module
// stays unchanged.
@Component({
  selector: 'app-admin-reviews',
  imports: [],
  templateUrl: './reviews.component.html',
  styleUrl: './reviews.component.css',
})
export class ReviewsComponent {
  readonly reviews: ReviewRow[] = SAMPLE_REVIEWS.map((review) => ({ ...review }));

  approve(review: ReviewRow): void {
    review.status = 'approved';
  }

  reject(review: ReviewRow): void {
    review.status = 'rejected';
  }
}
