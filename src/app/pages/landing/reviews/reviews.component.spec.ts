import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FakeRow, FakeSupabase } from '../../../core/testing/fake-supabase';
import { ReviewsComponent } from './reviews.component';

describe('ReviewsComponent', () => {
  async function render(supabase: FakeSupabase): Promise<ComponentFixture<ReviewsComponent>> {
    await TestBed.configureTestingModule({
      imports: [ReviewsComponent],
      providers: [supabase.provider()],
    }).compileComponents();
    const fixture = TestBed.createComponent(ReviewsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  // Approved Reviews, listed newest first.
  const holding = (...reviews: FakeRow[]) =>
    new FakeSupabase().withRows(
      'reviews',
      reviews.map((row, i) => ({ ...row, status: 'approved', date_created: `2026-11-0${9 - i}T10:00:00Z` })),
    );

  const review = (id: string, rating: number | null): FakeRow => ({ id, text: `Review ${id}`, rating });

  it('renders nothing when there are no approved Reviews', async () => {
    const fixture = await render(new FakeSupabase());
    expect(fixture.nativeElement.querySelector('section')).toBeNull();
    expect(fixture.nativeElement.textContent.trim()).toBe('');
  });

  it('renders nothing when the Reviews fail to load', async () => {
    const supabase = holding(review('a', 5));
    supabase.failingTables.add('reviews');
    const fixture = await render(supabase);
    expect(fixture.nativeElement.querySelector('section')).toBeNull();
  });

  it('shows the three newest approved Reviews', async () => {
    const fixture = await render(
      holding(review('a', 5), review('b', 4), review('c', null), review('d', 3)),
    );
    const quotes = [...fixture.nativeElement.querySelectorAll('blockquote')].map((q: Element) => q.textContent?.trim());
    expect(quotes).toEqual(['Review a', 'Review b', 'Review c']);
  });

  it('summarises the real ratings and count, skipping unrated Reviews', async () => {
    const fixture = await render(
      holding(review('a', 5), review('b', 4), review('c', null), review('d', 3)),
    );
    const summary = fixture.nativeElement.querySelector('.summary').textContent;
    expect(summary).toContain('4.0');
    expect(summary).toContain('from 4 reviews');
  });

  it('leaves the average out when no Review has a rating', async () => {
    const fixture = await render(holding(review('a', null)));
    expect(fixture.nativeElement.querySelector('.score')).toBeNull();
    expect(fixture.nativeElement.querySelector('.stars')).toBeNull();
    expect(fixture.nativeElement.querySelector('.summary').textContent).toContain('from 1 review ');
  });

  it('labels star ratings for screen readers', async () => {
    const fixture = await render(holding(review('a', 4)));
    expect(fixture.nativeElement.querySelector('.stars').getAttribute('aria-label')).toBe('Rated 4 out of 5');
  });

  it('draws at most five stars and never fails on an out-of-range rating', async () => {
    const fixture = await render(new FakeSupabase());
    const component = fixture.componentInstance;
    expect(component.stars(7)).toBe('★★★★★');
    expect(component.stars(-1)).toBe('☆☆☆☆☆');
    expect(component.stars(3)).toBe('★★★☆☆');
  });
});
