import { ComponentFixture, DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CatalogService } from '../../core/catalog.service';
import { CatalogItem } from '../../core/catalog-item.model';
import { ReviewService } from '../../core/review.service';
import { PublicReview } from '../../core/review.model';
import { LandingComponent } from './landing.component';

const ITEMS: CatalogItem[] = [
  'Bar Service',
  'Cabana Tent',
  'Generator',
  'Jumping Castle',
  'Mobile Fridge',
  'Stretch Tent',
  'Tables & Chairs',
  'Themed Decorations',
].map((name, i) => ({
  id: String(i),
  name,
  description: `${name} description`,
  price: 100 * (i + 1),
  kind: name === 'Bar Service' ? 'bar_service' : 'equipment',
}));

describe('LandingComponent', () => {
  let fixture: ComponentFixture<LandingComponent>;
  let el: HTMLElement;

  async function render(reviews: PublicReview[]) {
    await TestBed.configureTestingModule({
      imports: [LandingComponent],
      providers: [
        provideRouter([]),
        { provide: CatalogService, useValue: { getAll: () => Promise.resolve(ITEMS) } },
        { provide: ReviewService, useValue: { getApproved: () => Promise.resolve(reviews) } },
      ],
      deferBlockBehavior: DeferBlockBehavior.Manual,
    }).compileComponents();

    fixture = TestBed.createComponent(LandingComponent);
    fixture.detectChanges();
    for (const block of await fixture.getDeferBlocks()) {
      await block.render(DeferBlockState.Complete);
    }
    await fixture.whenStable();
    fixture.detectChanges();
    el = fixture.nativeElement;
  }

  const eyebrows = () => [...el.querySelectorAll('.eyebrow')].map((e) => e.textContent?.trim());

  it('shows the hero with the Request a Booking CTA', async () => {
    await render([]);
    const cta = el.querySelector('app-hero a.pill-primary');
    expect(cta?.textContent?.trim()).toBe('Request a Booking');
    expect(cta?.getAttribute('href')).toBe('/book');
  });

  it('shows six catalog cards, featuring the Bar Service', async () => {
    await render([]);
    const cards = el.querySelectorAll('app-catalog-item-card');
    expect(cards.length).toBe(6);
    const featured = el.querySelectorAll('app-catalog-item-card .featured');
    expect(featured.length).toBe(1);
    expect(featured[0].querySelector('h3')?.textContent?.trim()).toBe('Bar Service');
  });

  it('links to the full catalog', async () => {
    await render([]);
    expect(el.querySelector('.more a')?.getAttribute('href')).toBe('/products');
  });

  it('numbers the sections in order and leaves Reviews out when there are none', async () => {
    await render([]);
    expect(eyebrows()).toEqual([
      'Event hire · North West, South Africa',
      'What we offer / 01',
      'Why us / 02',
      'Your event / 03',
      'The bar / 04',
      'How it works / 06',
      'Peak season',
    ]);
    expect(el.querySelector('app-reviews section')).toBeNull();
  });

  it('shows the Reviews section when there are approved Reviews', async () => {
    await render([{ id: 'r1', text: 'Lovely day', rating: 5, dateCreated: '2026-11-01T10:00:00Z' }]);
    expect(eyebrows()).toContain('Reviews / 05');
    expect(el.querySelector('app-reviews blockquote')?.textContent?.trim()).toBe('Lovely day');
  });

  it('has exactly one page heading', async () => {
    await render([]);
    expect(el.querySelectorAll('h1').length).toBe(1);
  });
});
