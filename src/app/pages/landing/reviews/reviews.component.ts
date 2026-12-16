import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ReviewService } from '../../../core/review.service';
import { PublicReview } from '../../../core/review.model';

const SHOWN = 3;

// Reviews / 05: the newest approved Reviews. Renders nothing at all when
// there are none (or they fail to load): the storefront never shows
// invented reviews. The summary is computed from the approved Reviews'
// own ratings and is left out when none carries a rating.
@Component({
  selector: 'app-reviews',
  imports: [DatePipe, DecimalPipe],
  templateUrl: './reviews.component.html',
  styleUrl: './reviews.component.css',
})
export class ReviewsComponent implements OnInit {
  private readonly reviewService = inject(ReviewService);

  readonly reviews = signal<PublicReview[]>([]);
  readonly shown = signal<PublicReview[]>([]);
  readonly average = signal<number | null>(null);

  ngOnInit(): void {
    this.reviewService
      .getApproved()
      .then((reviews) => {
        const rated = reviews.filter((review) => review.rating !== null);
        this.reviews.set(reviews);
        this.shown.set(reviews.slice(0, SHOWN));
        this.average.set(
          rated.length === 0 ? null : rated.reduce((sum, review) => sum + review.rating!, 0) / rated.length,
        );
      })
      .catch(() => this.reviews.set([]));
  }

  stars(rating: number): string {
    return '★'.repeat(rating) + '☆'.repeat(Math.max(0, 5 - rating));
  }
}
