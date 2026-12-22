import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { FakeRow, FakeSupabase } from '../../core/testing/fake-supabase';
import { daysAhead } from '../../core/testing/dates';
import { ProductsComponent } from './products.component';
import { BookingDraftService } from '../../core/booking-draft.service';

const ITEMS: FakeRow[] = [
  { id: '1', name: 'Bar Service', description: 'A staffed bartender.', price: '1200.00', kind: 'bar_service' },
  { id: '2', name: 'Generator', description: 'Power.', price: '500.00', kind: 'equipment' },
  {
    id: '3',
    name: 'A Catalog Item with a much longer name than the others',
    description: 'A description long enough to need clamping to two lines in a fixed-size card, and then some more.',
    price: '350.00',
    kind: 'equipment',
  },
];

describe('ProductsComponent', () => {
  let fixture: ComponentFixture<ProductsComponent>;
  let el: HTMLElement;

  async function render(supabase: FakeSupabase, before?: () => void) {
    await TestBed.configureTestingModule({
      imports: [ProductsComponent],
      providers: [provideRouter([]), supabase.provider()],
    }).compileComponents();
    before?.();
    fixture = TestBed.createComponent(ProductsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    el = fixture.nativeElement;
  }

  const ZONES: FakeRow[] = [
    { id: 'z-local', name: 'Local', fee: '0.00' },
    { id: 'z-regional', name: 'Regional', fee: '350.00' },
    { id: 'z-far', name: 'Far away', fee: null },
  ];

  const catalog = () => new FakeSupabase().withRows('catalog_items', ITEMS).withRows('delivery_zones', ZONES);

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function sidebar(): HTMLElement {
    return el.querySelector('app-booking-sidebar') as HTMLElement;
  }

  function sidebarLines(): string[] {
    return [...sidebar().querySelectorAll('li')].map((li) => li.querySelector('.line-name')?.textContent?.trim() ?? '');
  }

  function total(): string {
    return sidebar().querySelector('.total')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  async function add(name: string) {
    const card = [...el.querySelectorAll('app-catalog-item-card')].find(
      (candidate) => candidate.querySelector('h3')?.textContent?.trim() === name,
    );
    (card?.querySelector('button.action') as HTMLButtonElement).click();
    await settle();
  }

  async function chooseZone(name: string) {
    const select = sidebar().querySelector('select') as HTMLSelectElement;
    const option = [...select.options].find((candidate) => candidate.textContent?.includes(name))!;
    select.value = option.value;
    select.dispatchEvent(new Event('change'));
    await settle();
  }

  function continueButton(): HTMLButtonElement | null {
    return [...sidebar().querySelectorAll('button')].find((button) => button.textContent?.includes('Continue')) ?? null;
  }

  async function chooseDate(date: string) {
    const input = sidebar().querySelector('input[type="date"]') as HTMLInputElement;
    input.value = date;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  function card(name: string): HTMLElement {
    return [...el.querySelectorAll('app-catalog-item-card')].find(
      (candidate) => candidate.querySelector('h3')?.textContent?.trim() === name,
    ) as HTMLElement;
  }

  function flags(): string[] {
    return [...sidebar().querySelectorAll('.line-flag')].map((flag) => flag.textContent?.trim() ?? '');
  }

  describe('building a Booking in the sidebar', () => {
    it('starts with nothing picked and no way to continue', async () => {
      await render(catalog());
      expect(sidebar().textContent).toContain('Nothing picked yet');
      expect(total()).toContain('0');
      expect(continueButton()).toBeNull();
    });

    it('adds a Catalog Item from its card and shows the running total', async () => {
      await render(catalog());
      await add('Generator');
      expect(sidebarLines()).toEqual(['Generator × 1']);
      expect(total()).toContain('500');
      expect(continueButton()?.textContent).toContain('Continue');
    });

    it('counts the same item added again and adds it to the total', async () => {
      await render(catalog());
      await add('Generator');
      await add('Bar Service');
      await add('Generator');
      expect(sidebarLines()).toEqual(['Generator × 2', 'Bar Service × 1']);
      expect(total()).toContain('2,200');
    });

    it('removes items from the sidebar', async () => {
      await render(catalog());
      await add('Generator');
      await add('Bar Service');
      (sidebar().querySelector('button[aria-label="Remove one Generator"]') as HTMLButtonElement).click();
      await settle();
      expect(sidebarLines()).toEqual(['Bar Service × 1']);
      expect(total()).toContain('1,200');

      (sidebar().querySelector('button[aria-label="Remove one Bar Service"]') as HTMLButtonElement).click();
      await settle();
      expect(sidebarLines()).toEqual([]);
      expect(continueButton()).toBeNull();
    });

    it('adds the Delivery Zone fee to the total', async () => {
      await render(catalog());
      await add('Generator');
      await chooseZone('Regional');
      expect(total()).toContain('850');
    });

    it('prices a promoted item at its discount while the Promotion is live, card and total alike', async () => {
      const supabase = catalog();
      const promotion = supabase.seed('promotions', {
        name: 'Generator week',
        percent_off: 20,
        starts_at: new Date(Date.now() - 3_600_000).toISOString(),
        ends_at: new Date(Date.now() + 3_600_000).toISOString(),
      });
      supabase.seed('promotion_items', { promotion_id: promotion['id'], catalog_item_id: '2' });
      await render(supabase);

      const card = [...el.querySelectorAll('app-catalog-item-card')].find(
        (candidate) => candidate.querySelector('h3')?.textContent?.trim() === 'Generator',
      )!;
      expect(card.querySelector('.price .now')?.textContent).toContain('400');
      expect(card.querySelector('.price del')?.textContent).toContain('500');

      await add('Generator');
      await add('Generator');
      expect(sidebar().querySelector('.line-price')?.textContent).toContain('800');
      expect(total()).toContain('800');
    });

    it('shows the regular price once a Promotion has ended', async () => {
      const supabase = catalog();
      const promotion = supabase.seed('promotions', {
        name: 'Last week',
        percent_off: 20,
        starts_at: new Date(Date.now() - 7_200_000).toISOString(),
        ends_at: new Date(Date.now() - 3_600_000).toISOString(),
      });
      supabase.seed('promotion_items', { promotion_id: promotion['id'], catalog_item_id: '2' });
      await render(supabase);

      expect(el.querySelector('.price del')).toBeNull();
      await add('Generator');
      expect(total()).toContain('500');
    });

    it('says delivery to a Price On Application zone is quoted separately', async () => {
      await render(catalog());
      await add('Generator');
      await chooseZone('Far away');
      expect(sidebar().textContent).toContain('Price on application');
      expect(total()).toContain('500');
    });

    it('shows and keeps the event date', async () => {
      await render(catalog());
      await chooseDate(daysAhead(20));
      expect(TestBed.inject(BookingDraftService).eventDate()).toBe(daysAhead(20));
    });
  });

  describe('availability on the chosen date', () => {
    const day = daysAhead(30);

    // Two Generators, one already taken on `day`; the Bar Service and the
    // third item have no Units, so they are never short.
    function withUnits(): FakeSupabase {
      const supabase = catalog().withRows('units', [
        { id: 'gen-1', catalog_item_id: '2', label: 'Generator 1' },
        { id: 'gen-2', catalog_item_id: '2', label: 'Generator 2' },
      ]);
      supabase.seed('booking_item_units', { booking_item_id: 'earlier', unit_id: 'gen-1', event_date: day });
      return supabase;
    }

    it('asks for the date first and shows no counts until then', async () => {
      await render(withUnits());
      expect(sidebar().textContent).toContain('Choose your event date first');
      expect(card('Generator').querySelector('.availability')).toBeNull();
      await add('Generator');
      expect(continueButton()?.disabled).toBeTrue();
    });

    it('shows how many are free once a date is chosen, and caps adding at that', async () => {
      await render(withUnits());
      await chooseDate(day);
      expect(card('Generator').querySelector('.availability')?.textContent?.trim()).toBe('1 free on this date');
      expect(card('Bar Service').querySelector('.availability')).toBeNull();

      await add('Generator');
      await add('Generator');
      expect(sidebarLines()).toEqual(['Generator × 1']);
      expect(card('Generator').querySelector('.availability')?.textContent?.trim()).toBe('All 1 free are in your booking');
      expect((sidebar().querySelector('button[aria-label="Add one more Generator"]') as HTMLButtonElement).disabled).toBeTrue();
      expect(continueButton()?.disabled).toBeFalse();
    });

    it('shows an item with nothing free as unavailable', async () => {
      const supabase = withUnits();
      supabase.seed('booking_item_units', { booking_item_id: 'earlier', unit_id: 'gen-2', event_date: day });
      await render(supabase);
      await chooseDate(day);
      expect(card('Generator').querySelector('.availability')?.textContent?.trim()).toBe('Unavailable on this date');
      expect((card('Generator').querySelector('button.action') as HTMLButtonElement).disabled).toBeTrue();
      await add('Generator');
      expect(sidebarLines()).toEqual([]);
    });

    it('flags picked items a new date cannot cover and holds back Continue until they are fixed', async () => {
      await render(withUnits());
      await chooseDate(daysAhead(31));
      await add('Generator');
      await add('Generator');
      await add('Bar Service');
      expect(flags()).toEqual([]);

      await chooseDate(day);
      expect(flags()).toEqual(['Only 1 free on this date']);
      expect(sidebar().querySelector('li.flagged .line-name')?.textContent?.trim()).toBe('Generator × 2');
      expect(continueButton()?.disabled).toBeTrue();
      expect(sidebar().textContent).toContain('Change the date or remove the flagged items to continue.');

      (sidebar().querySelector('button[aria-label="Remove one Generator"]') as HTMLButtonElement).click();
      await settle();
      expect(flags()).toEqual([]);
      expect(continueButton()?.disabled).toBeFalse();
    });

    it('checks again on Continue and stays put when something has been booked meanwhile', async () => {
      const supabase = withUnits();
      await render(supabase);
      const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
      await chooseDate(day);
      await add('Generator');

      supabase.seed('booking_item_units', { booking_item_id: 'meanwhile', unit_id: 'gen-2', event_date: day });
      continueButton()!.click();
      await settle();
      expect(navigate).not.toHaveBeenCalled();
      expect(flags()).toEqual(['Not available on this date']);
    });

    it('goes on to the booking wizard when the date still covers everything', async () => {
      await render(withUnits());
      const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
      await chooseDate(day);
      await add('Generator');
      continueButton()!.click();
      await settle();
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(String(navigate.calls.mostRecent().args[0])).toBe('/book');
    });

    it('refuses a date in the past or too far ahead', async () => {
      await render(withUnits());
      await add('Generator');
      await chooseDate(daysAhead(-1));
      expect(sidebar().textContent).toContain('Choose a date from today up to two years ahead.');
      expect(continueButton()?.disabled).toBeTrue();
    });

    it('still lets the Customer continue when availability cannot be checked', async () => {
      const supabase = withUnits();
      supabase.failingFunctions.add('item_availability');
      await render(supabase);
      await chooseDate(day);
      await add('Generator');
      await add('Generator');
      expect(sidebar().textContent).toContain('Could not check availability right now');
      expect(continueButton()?.disabled).toBeFalse();
    });

    it('reads the counts for a date already chosen when the page opens', async () => {
      await render(withUnits(), () => TestBed.inject(BookingDraftService).eventDate.set(day));
      expect(card('Generator').querySelector('.availability')?.textContent?.trim()).toBe('1 free on this date');
    });
  });

  it('shows every Catalog Item as a fixed-size card in the card grid', async () => {
    await render(catalog());
    const cards = [...el.querySelectorAll('.card-grid app-catalog-item-card')] as HTMLElement[];
    expect(cards.length).toBe(3);
    const sizes = cards.map((card) => {
      const rect = card.getBoundingClientRect();
      return `${rect.width}x${rect.height}`;
    });
    expect(cards.every((card) => card.classList.contains('fixed-size'))).toBeTrue();
    expect(new Set(sizes).size).toBe(1);
  });

  it('features only the Bar Service', async () => {
    await render(catalog());
    const featured = el.querySelectorAll('.featured');
    expect(featured.length).toBe(1);
    expect(featured[0].querySelector('h3')?.textContent?.trim()).toBe('Bar Service');
  });

  it('shows a readable error when the catalog fails to load', async () => {
    const supabase = catalog();
    supabase.failingTables.add('catalog_items');
    await render(supabase);
    expect(el.querySelector('.error')?.textContent).toContain('Could not load the catalog');
  });
});
