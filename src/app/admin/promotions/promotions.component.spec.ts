import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PromotionsComponent, toLocalInput } from './promotions.component';
import { FakeSupabase } from '../../core/testing/fake-supabase';

const CASTLE = 'c-castle';
const FRIDGE = 'c-fridge';
const TENT = 'c-tent';
const HOUR = 3_600_000;
const iso = (offset: number) => new Date(Date.now() + offset).toISOString();

// A datetime-local input value, in the browser's own time zone, for a
// time this far from now.
const localInput = (offset: number) => toLocalInput(iso(offset));

function seeded(): FakeSupabase {
  const fake = FakeSupabase.signedInWith(['admin']).withRows('catalog_items', [
    { id: CASTLE, name: 'Jumping Castle', description: null, price: '850.00', kind: 'equipment' },
    { id: FRIDGE, name: 'Mobile Fridge', description: null, price: '450.00', kind: 'equipment' },
    { id: TENT, name: 'Cabana Tent', description: null, price: '600.00', kind: 'equipment', is_active: false },
  ]);
  const promotions = [
    { id: 'p-live', name: 'Weekend rate', percent_off: 20, starts_at: iso(-HOUR), ends_at: iso(HOUR), items: [CASTLE, FRIDGE] },
    { id: 'p-soon', name: 'Spring sale', percent_off: 10, starts_at: iso(24 * HOUR), ends_at: iso(48 * HOUR), items: [FRIDGE] },
    { id: 'p-past', name: 'Old deal', percent_off: 5, starts_at: iso(-48 * HOUR), ends_at: iso(-24 * HOUR), items: [CASTLE] },
    { id: 'p-off', name: 'Pulled deal', percent_off: 50, starts_at: iso(-HOUR), ends_at: iso(HOUR), items: [CASTLE], is_active: false },
  ];
  for (const { items, ...promotion } of promotions) {
    fake.seed('promotions', promotion);
    for (const item of items) {
      fake.seed('promotion_items', { promotion_id: promotion.id, catalog_item_id: item });
    }
  }
  return fake;
}

describe('PromotionsComponent', () => {
  let supabase: FakeSupabase;
  let fixture: ComponentFixture<PromotionsComponent>;
  let root: HTMLElement;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function open(fake: FakeSupabase = seeded()): Promise<void> {
    supabase = fake;
    TestBed.configureTestingModule({ imports: [PromotionsComponent], providers: [supabase.provider()] });
    fixture = TestBed.createComponent(PromotionsComponent);
    root = fixture.nativeElement as HTMLElement;
    await settle();
  }

  const text = (element: Element | null) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

  function row(name: string): HTMLTableRowElement | null {
    return [...root.querySelectorAll<HTMLTableRowElement>('.promotion-list tbody tr')].find((candidate) =>
      candidate.textContent?.includes(name),
    ) ?? null;
  }

  async function press(label: string, scope: ParentNode = root): Promise<void> {
    const target = [...scope.querySelectorAll('button')].find((candidate) => text(candidate) === label);
    if (!target) {
      throw new Error(`no button ${label}`);
    }
    target.click();
    await settle();
  }

  function form(): HTMLFormElement {
    const found = root.querySelector<HTMLFormElement>('form.promotion-form');
    if (!found) {
      throw new Error('Promotion form not open');
    }
    return found;
  }

  function field<T extends HTMLInputElement | HTMLSelectElement>(name: string): T {
    return form().querySelector<T>(`[name="${name}"]`)!;
  }

  function fill(values: Record<string, string>): void {
    for (const [name, value] of Object.entries(values)) {
      const input = field<HTMLInputElement>(name);
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
  }

  function setItem(catalogItemId: string, checked: boolean): void {
    const box = form().querySelector<HTMLInputElement>(`input[type="checkbox"][value="${catalogItemId}"]`)!;
    if (box.checked !== checked) {
      box.click();
    }
  }

  async function save(): Promise<void> {
    form().dispatchEvent(new Event('submit'));
    await settle();
  }

  const errors = () => [...root.querySelectorAll('.field-error')].map((error) => text(error));

  const links = (promotionId: string) =>
    supabase.tables.promotion_items
      .filter((link) => link['promotion_id'] === promotionId)
      .map((link) => [link['catalog_item_id'], link['is_active']]);

  it('lists the active Promotions with their discount, Catalog Items and whether each is live', async () => {
    await open();
    expect(text(row('Weekend rate'))).toContain('20% off');
    expect(text(row('Weekend rate'))).toContain('Jumping Castle, Mobile Fridge');
    expect(text(row('Weekend rate'))).toContain('Live');
    expect(text(row('Spring sale'))).toContain('Scheduled');
    expect(text(row('Old deal'))).toContain('Ended');
    expect(row('Pulled deal')).toBeNull();
  });

  it('shows inactive Promotions, marked Inactive, while Show inactive is ticked', async () => {
    await open();
    root.querySelector<HTMLInputElement>('input.show-inactive')!.click();
    await settle();
    expect(text(row('Pulled deal'))).toContain('Inactive');
  });

  it('creates a Promotion on the chosen Catalog Items, which is then listed', async () => {
    await open();
    await press('Add Promotion');
    fill({ name: ' Castle week ', percentOff: '15', startsAt: localInput(-HOUR), endsAt: localInput(5 * 24 * HOUR) });
    setItem(CASTLE, true);
    await save();

    expect(root.querySelector('form.promotion-form')).toBeNull();
    expect(text(row('Castle week'))).toContain('15% off');
    expect(text(row('Castle week'))).toContain('Live');
    const created = supabase.tables.promotions.find((promotion) => promotion['name'] === 'Castle week')!;
    expect(created['percent_off']).toBe(15);
    expect(links(created['id'] as string)).toEqual([[CASTLE, true]]);
  });

  it('offers only active Catalog Items to promote', async () => {
    await open();
    await press('Add Promotion');
    expect(form().querySelector(`input[value="${TENT}"]`)).toBeNull();
    expect(form().querySelector(`input[value="${FRIDGE}"]`)).not.toBeNull();
  });

  it('asks for a name, a whole percentage from 1 to 100, an end after the start and a Catalog Item', async () => {
    await open();
    await press('Add Promotion');
    fill({ name: '  ', percentOff: '0', startsAt: localInput(HOUR), endsAt: localInput(HOUR) });
    await save();
    expect(errors()).toEqual([
      'Enter a name.',
      'Enter a whole percentage from 1 to 100.',
      'End after the start.',
      'Choose at least one Catalog Item.',
    ]);

    fill({ name: 'Deal', percentOff: '12.5', endsAt: localInput(2 * HOUR) });
    setItem(FRIDGE, true);
    await save();
    expect(errors()).toEqual(['Enter a whole percentage from 1 to 100.']);

    fill({ percentOff: '100' });
    await save();
    expect(errors()).toEqual([]);
    expect(text(row('Deal'))).toContain('100% off');
  });

  it('asks for both a start and an end', async () => {
    await open();
    await press('Add Promotion');
    fill({ name: 'Deal', percentOff: '10' });
    setItem(FRIDGE, true);
    await save();
    expect(errors()).toEqual(['Enter a start and an end.']);
  });

  it('edits a Promotion from its saved values, relinking Catalog Items without duplicating them', async () => {
    await open();
    await press('Edit', row('Weekend rate')!);
    expect(field<HTMLInputElement>('name').value).toBe('Weekend rate');
    expect(field<HTMLInputElement>('percentOff').value).toBe('20');
    expect(form().querySelector<HTMLInputElement>(`input[value="${CASTLE}"]`)!.checked).toBeTrue();

    fill({ percentOff: '25' });
    setItem(CASTLE, false);
    await save();
    expect(text(row('Weekend rate'))).toContain('25% off');
    expect(text(row('Weekend rate'))).not.toContain('Jumping Castle');
    expect(links('p-live')).toEqual([
      [CASTLE, false],
      [FRIDGE, true],
    ]);

    await press('Edit', row('Weekend rate')!);
    setItem(CASTLE, true);
    await save();
    expect(links('p-live')).toEqual([
      [CASTLE, true],
      [FRIDGE, true],
    ]);
  });

  it('deactivates a Promotion, hiding it, and reactivates it from Show inactive', async () => {
    await open();
    await press('Deactivate', row('Weekend rate')!);
    expect(row('Weekend rate')).toBeNull();
    expect(supabase.tables.promotions.find((promotion) => promotion['id'] === 'p-live')!['is_active']).toBeFalse();

    root.querySelector<HTMLInputElement>('input.show-inactive')!.click();
    await settle();
    await press('Reactivate', row('Weekend rate')!);
    expect(text(row('Weekend rate'))).toContain('Live');
  });

  it('keeps the form open and says why when saving fails', async () => {
    await open();
    await press('Add Promotion');
    fill({ name: 'Deal', percentOff: '10', startsAt: localInput(HOUR), endsAt: localInput(2 * HOUR) });
    setItem(FRIDGE, true);
    supabase.failingTables.add('promotions');
    await save();
    expect(text(root.querySelector('[role="alert"]'))).toBe('Could not save the Promotion: connection lost');
    expect(field<HTMLInputElement>('name').value).toBe('Deal');
  });

  it('saves nothing of a new Promotion when its Catalog Items cannot be saved', async () => {
    await open();
    await press('Add Promotion');
    fill({ name: 'Deal', percentOff: '10', startsAt: localInput(HOUR), endsAt: localInput(2 * HOUR) });
    setItem(FRIDGE, true);
    supabase.failingTables.add('promotion_items');
    await save();
    expect(text(root.querySelector('[role="alert"]'))).toBe('Could not save the Promotion: connection lost');
    expect(supabase.tables.promotions.some((promotion) => promotion['name'] === 'Deal')).toBeFalse();
  });

  it('leaves an edited Promotion as it was when its Catalog Items cannot be saved', async () => {
    await open();
    await press('Edit', row('Weekend rate')!);
    fill({ percentOff: '25' });
    setItem(CASTLE, false);
    supabase.failingTables.add('promotion_items');
    await save();
    expect(text(root.querySelector('[role="alert"]'))).toBe('Could not save the Promotion: connection lost');
    expect(supabase.tables.promotions.find((promotion) => promotion['id'] === 'p-live')!['percent_off']).toBe(20);
    expect(links('p-live')).toEqual([
      [CASTLE, true],
      [FRIDGE, true],
    ]);
  });

  it('shows a load failure', async () => {
    const fake = seeded();
    fake.failingTables.add('promotions');
    await open(fake);
    expect(text(root.querySelector('[role="alert"]'))).toBe('Could not load Promotions: connection lost');
  });

  it('says there are no Promotions yet when there are none', async () => {
    await open(FakeSupabase.signedInWith(['admin']));
    expect(root.textContent).toContain('No Promotions yet.');
  });
});
