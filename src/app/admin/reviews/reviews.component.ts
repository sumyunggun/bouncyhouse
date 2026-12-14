import { Component } from '@angular/core';

// Review — db/schema/reviews.ts. Pending approval queue for Content
// Writer (also Admin). Approve/Reject are stubbed — no Supabase mutation
// yet this phase.
interface ReviewRow {
  reviewerName: string;
  rating: number;
  snippet: string;
  status: 'pending' | 'approved' | 'rejected';
}

@Component({
  selector: 'app-admin-reviews',
  imports: [],
  templateUrl: './reviews.component.html',
  styleUrl: './reviews.component.css',
})
export class ReviewsComponent {
  readonly reviews: ReviewRow[] = [
    {
      reviewerName: 'Karabo Molefe',
      rating: 5,
      snippet: 'The Jumping Castle was a huge hit at my daughter’s party...',
      status: 'pending',
    },
    {
      reviewerName: 'Werner Steyn',
      rating: 4,
      snippet: 'Bar Service staff were great, delivery was a bit late...',
      status: 'pending',
    },
  ];

  approve(review: ReviewRow): void {
    // TODO: persist review_status = 'approved' via Supabase once wired up.
    review.status = 'approved';
  }

  reject(review: ReviewRow): void {
    // TODO: persist review_status = 'rejected' via Supabase once wired up.
    review.status = 'rejected';
  }
}
