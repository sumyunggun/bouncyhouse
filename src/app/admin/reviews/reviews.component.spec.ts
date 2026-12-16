import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ReviewsComponent } from './reviews.component';
import { SAMPLE_REVIEWS } from '../../core/reviews.data';

describe('ReviewsComponent', () => {
  let fixture: ComponentFixture<ReviewsComponent>;
  let component: ReviewsComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ReviewsComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(ReviewsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('approves a pending Review when Approve is clicked', () => {
    const review = component.reviews[0];
    component.approve(review);
    expect(review.status).toBe('approved');
  });

  it('rejects a pending Review when Reject is clicked', () => {
    const review = component.reviews[0];
    component.reject(review);
    expect(review.status).toBe('rejected');
  });

  it('leaves the shared sample Reviews untouched when one is approved', () => {
    component.approve(component.reviews[0]);
    expect(SAMPLE_REVIEWS[0].status).toBe('pending');
  });
});
