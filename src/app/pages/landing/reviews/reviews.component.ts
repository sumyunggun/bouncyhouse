import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { REVIEWS } from '../../../core/landing-content/reviews';
import { LandingContentService } from '../../../core/landing-content.service';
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
  readonly content = inject(LandingContentService);
  readonly fields = REVIEWS;

  readonly reviews = signal<PublicReview[]>([]);
  readonly shown = computed(() => this.reviews().slice(0, SHOWN));
  readonly average = computed(() => {
    const ratings = this.reviews()
      .map((review) => review.rating)
      .filter((rating): rating is number => rating !== null);
    return ratings.length === 0 ? null : ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length;
  });

  ngOnInit(): void {
    this.reviewService
      .getApproved()
      .then((reviews) => this.reviews.set(reviews))
      .catch(() => this.reviews.set([]));
  }

  stars(rating: number): string {
    const filled = Math.min(5, Math.max(0, Math.round(rating)));
    return '★'.repeat(filled) + '☆'.repeat(5 - filled);
  }
}
