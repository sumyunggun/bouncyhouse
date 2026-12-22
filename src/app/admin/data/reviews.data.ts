// Sample pending Reviews for the admin home's pending-Reviews panel. The
// Reviews section reads the real ones (admin-reviews.service.ts).
export type ReviewStatus = 'pending' | 'approved' | 'rejected';

export interface ReviewRow {
  reviewerName: string;
  rating: number;
  snippet: string;
  status: ReviewStatus;
}

export const SAMPLE_REVIEWS: readonly Readonly<ReviewRow>[] = [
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
