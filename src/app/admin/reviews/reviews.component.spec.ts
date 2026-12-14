import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ReviewsComponent } from './reviews.component';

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
});
