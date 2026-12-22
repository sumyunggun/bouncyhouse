import { ComponentFixture, DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeRow, FakeSupabase } from '../../core/testing/fake-supabase';
import { LandingComponent } from './landing.component';

const ITEMS: FakeRow[] = [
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
  price: `${100 * (i + 1)}.00`,
  kind: name === 'Bar Service' ? 'bar_service' : 'equipment',
}));

describe('LandingComponent', () => {
  let fixture: ComponentFixture<LandingComponent>;
  let el: HTMLElement;

  async function render(reviews: FakeRow[], content: FakeRow[] = []) {
    await TestBed.configureTestingModule({
      imports: [LandingComponent],
      providers: [
        provideRouter([]),
        new FakeSupabase()
          .withRows('catalog_items', ITEMS)
          .withRows('reviews', reviews)
          .withRows('content', content)
          .provider(),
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
    await render([{ id: 'r1', text: 'Lovely day', rating: 5, status: 'approved' }]);
    expect(eyebrows()).toContain('Reviews / 05');
    expect(el.querySelector('app-reviews blockquote')?.textContent?.trim()).toBe('Lovely day');
  });

  describe('landing content', () => {
    const text = (selector: string) => el.querySelector(selector)?.textContent?.trim().replace(/\s+/g, ' ');
    const texts = (selector: string) => [...el.querySelectorAll(selector)].map((e) => e.textContent?.trim());
    const IMAGE = 'moods.mood_2.image/0b6f6c1e-7a52-4c1b-9d55-3c0f1f4f5a10.jpg';

    it('shows the built-in copy and placeholders when no content is stored', async () => {
      await render([]);
      expect(text('app-hero h1')).toBe('Bouncy castles, bars & everything in between.');
      expect(text('#offer-heading')).toBe('Everything for the party.');
      expect(texts('app-why-us h3')).toEqual(['Delivered to you', 'Free Local delivery', 'A staffed bar', 'No account needed']);
      expect(texts('app-hero .ticker .item').slice(0, 2)).toEqual(['Jumping castles', 'Stretch & cabana tents']);
      expect(el.querySelector('app-moods li:nth-child(2) img')?.getAttribute('src')).toBe('placeholders/mood-wedding.svg');
      expect(text('app-promo .sticker')).toBe('Book early');
    });

    it('shows the stored copy and images in every section', async () => {
      await render(
        [{ id: 'r1', text: 'Lovely day', rating: 5, status: 'approved' }],
        [
          { section_key: 'hero.headline', value: 'Big bouncy' },
          { section_key: 'hero.headline_accent', value: 'fun.' },
          { section_key: 'hero.ticker', value: 'Castles\nTents' },
          { section_key: 'showcase.headline_accent', value: 'celebration.' },
          { section_key: 'why_us.feature_2.title', value: 'Free nearby delivery' },
          { section_key: 'moods.mood_3.title', value: 'Year-end function' },
          { section_key: 'moods.mood_2.image', value: IMAGE },
          { section_key: 'bar.spec_1.detail', value: 'Two bartenders' },
          { section_key: 'reviews.headline', value: 'What parents say about' },
          { section_key: 'how.step_5.text', value: 'Have fun.' },
          { section_key: 'promo.headline', value: 'Winter special?' },
        ],
      );
      expect(text('app-hero h1')).toBe('Big bouncy fun.');
      expect(texts('app-hero .ticker .item')).toEqual(['Castles', 'Tents', 'Castles', 'Tents']);
      expect(text('#offer-heading')).toBe('Everything for the celebration.');
      expect(texts('app-why-us h3')[1]).toBe('Free nearby delivery');
      expect(texts('app-moods h3')[2]).toBe('Year-end function');
      expect(el.querySelector('app-moods li:nth-child(2) img')?.getAttribute('src')).toBe(
        `https://fake.supabase.test/storage/v1/object/public/landing-images/${IMAGE}`,
      );
      expect(texts('app-bar-service dd')[0]).toBe('Two bartenders');
      expect(text('#reviews-heading')).toBe('What parents say about real parties.');
      expect(texts('app-how-it-works li p')[4]).toBe('Have fun.');
      expect(text('#promo-heading')).toBe('Winter special?Get in early.');
    });

    it('keeps the built-in copy for a deactivated row', async () => {
      await render([], [{ section_key: 'hero.headline', value: 'Retired', is_active: false }]);
      expect(text('app-hero h1')).toBe('Bouncy castles, bars & everything in between.');
    });

    it('shows markup in stored content as text, never as HTML', async () => {
      const markup = '<img src=x onerror="window.pwned=1"><b>Bold</b>';
      await render([], [
        { section_key: 'hero.headline', value: markup },
        { section_key: 'why_us.feature_1.text', value: '<script>window.pwned=1</script>' },
      ]);
      const heading = el.querySelector('app-hero h1') as HTMLElement;
      expect(heading.textContent).toContain(markup);
      expect(heading.querySelector('img, b')).toBeNull();
      expect(el.querySelector('app-why-us li p')?.textContent).toBe('<script>window.pwned=1</script>');
      expect(el.querySelector('app-why-us script')).toBeNull();
      expect((window as unknown as { pwned?: number }).pwned).toBeUndefined();
    });
  });

  it('has exactly one page heading', async () => {
    await render([]);
    expect(el.querySelectorAll('h1').length).toBe(1);
  });
});
