import { ComponentFixture, TestBed } from '@angular/core/testing';

import { InventoryComponent } from './inventory.component';
import { Role } from '../../core/auth.service';
import { FakeSupabase } from '../../core/testing/fake-supabase';

const CASTLE = 'c-castle';
const FRIDGE = 'c-fridge';
const BAR = 'c-bar';

function seededAsAdmin(): FakeSupabase {
  return FakeSupabase.signedInWith(['admin'])
    .withRows('catalog_items', [
      { id: FRIDGE, name: 'Mobile Fridge', description: 'Keeps drinks cold', price: '450.00', kind: 'equipment' },
      { id: CASTLE, name: 'Jumping Castle', description: 'Inflatable castle', price: '850.00', kind: 'equipment' },
      { id: BAR, name: 'Bar Service', description: null, price: '1500.00', kind: 'bar_service', is_active: false },
    ])
    .withRows('units', [
      { id: 'u-1', catalog_item_id: CASTLE, label: 'Castle 1' },
      { id: 'u-2', catalog_item_id: CASTLE, label: 'Castle 2' },
      { id: 'u-3', catalog_item_id: CASTLE, label: 'Castle 3', is_active: false },
    ]);
}

describe('InventoryComponent', () => {
  let supabase: FakeSupabase;
  let fixture: ComponentFixture<InventoryComponent>;
  let root: HTMLElement;

  function create(fake: FakeSupabase): void {
    supabase = fake;
    TestBed.configureTestingModule({
      imports: [InventoryComponent],
      providers: [supabase.provider()],
    });
    fixture = TestBed.createComponent(InventoryComponent);
    root = fixture.nativeElement as HTMLElement;
  }

  async function open(fake: FakeSupabase = seededAsAdmin()): Promise<void> {
    create(fake);
    await settle();
  }

  function alertText(): string {
    return root.querySelector('[role="alert"]')?.textContent?.trim() ?? '';
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function rowTexts(selector = '.inventory-items tbody tr'): string[] {
    return [...root.querySelectorAll(selector)].map((row) =>
      (row.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
  }

  function click(element: Element | null): void {
    if (!element) {
      throw new Error('element not found');
    }
    (element as HTMLElement).click();
  }

  function button(label: string, scope: ParentNode = root): HTMLButtonElement | null {
    return (
      [...scope.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === label) ??
      null
    );
  }

  function itemRow(name: string): HTMLTableRowElement | null {
    return (
      [...root.querySelectorAll<HTMLTableRowElement>('.inventory-items tbody tr')].find((row) =>
        row.textContent?.includes(name),
      ) ?? null
    );
  }

  async function toggleShowInactive(): Promise<void> {
    click(root.querySelector('input.show-inactive'));
    await settle();
  }

  interface ItemFields {
    name?: string;
    description?: string;
    price?: string;
    kind?: string;
  }

  function itemForm(): HTMLFormElement {
    const form = root.querySelector<HTMLFormElement>('form.item-form');
    if (!form) {
      throw new Error('Catalog Item form not open');
    }
    return form;
  }

  function setField(form: HTMLFormElement, name: string, value: string): void {
    const field = form.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[name="${name}"]`);
    if (!field) {
      throw new Error(`field ${name} not found`);
    }
    field.value = value;
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input'));
  }

  async function submitItemForm(fields: ItemFields): Promise<void> {
    const form = itemForm();
    for (const [name, value] of Object.entries(fields)) {
      setField(form, name, value as string);
    }
    form.dispatchEvent(new Event('submit'));
    await settle();
  }

  function fieldErrors(): string[] {
    return [...root.querySelectorAll('.field-error')].map((error) => error.textContent?.trim() ?? '');
  }

  it('lists the active Catalog Items from the database by name, with their active Unit counts', async () => {
    await open();
    const rows = rowTexts();
    expect(rows.length).toBe(2);
    expect(rows[0]).toContain('Jumping Castle');
    expect(rows[0]).toContain('Equipment');
    expect(rows[0]).toContain('R850.00');
    expect(rows[0]).toContain('2');
    expect(rows[1]).toContain('Mobile Fridge');
    expect(root.textContent).not.toContain('Bar Service');
    expect(root.textContent).not.toContain('Stretch Tent');
  });

  it('shows inactive Catalog Items, marked Inactive, only while Show inactive is ticked', async () => {
    await open();
    await toggleShowInactive();
    expect(itemRow('Bar Service')?.textContent).toContain('Inactive');
    expect(itemRow('Jumping Castle')?.textContent).not.toContain('Inactive');

    await toggleShowInactive();
    expect(itemRow('Bar Service')).toBeNull();
  });

  it('says it is loading until the inventory arrives', async () => {
    create(seededAsAdmin());
    fixture.detectChanges();
    expect(root.textContent).toContain('Loading inventory');
    await settle();
    expect(root.textContent).not.toContain('Loading inventory');
  });

  it('shows a load failure and loads again on Retry', async () => {
    const fake = seededAsAdmin();
    fake.failingTables.add('catalog_items');
    await open(fake);
    expect(alertText()).toBe('Could not load inventory: connection lost');
    expect(itemRow('Jumping Castle')).toBeNull();

    fake.failingTables.clear();
    click(button('Retry'));
    await settle();
    expect(alertText()).toBe('');
    expect(itemRow('Jumping Castle')).not.toBeNull();
  });

  it('says there are no Catalog Items yet when the database has none', async () => {
    await open(FakeSupabase.signedInWith(['admin']));
    expect(root.textContent).toContain('No Catalog Items yet.');
  });

  it('points to Show inactive when every Catalog Item is inactive', async () => {
    await open(
      FakeSupabase.signedInWith(['admin']).withRows('catalog_items', [
        { id: BAR, name: 'Bar Service', description: null, price: '1500.00', kind: 'bar_service', is_active: false },
      ]),
    );
    expect(root.textContent).toContain('No active Catalog Items. Tick Show inactive to see 1 inactive.');
  });

  it('adds a Catalog Item that then appears in the list', async () => {
    await open();
    click(button('Add Catalog Item'));
    await settle();
    await submitItemForm({ name: '  Stretch Tent ', description: 'Covers 50 guests', price: '1200', kind: 'equipment' });

    expect(root.querySelector('form.item-form')).toBeNull();
    const row = itemRow('Stretch Tent');
    expect(row?.textContent).toContain('R1,200.00');
    expect(row?.textContent).toContain('Equipment');
    expect(row?.textContent).toContain('Active');
  });

  it('asks for a name, a kind and a price of 0 or more before saving', async () => {
    await open();
    click(button('Add Catalog Item'));
    await settle();
    await submitItemForm({ name: '   ', price: '-1' });

    expect(fieldErrors()).toEqual(['Enter a name.', 'Enter a price of 0 or more.', 'Choose a kind.']);
    expect(rowTexts().length).toBe(2);

    await submitItemForm({ name: 'Free Balloons', price: '', kind: 'equipment' });
    expect(fieldErrors()).toEqual(['Enter a price of 0 or more.']);

    await submitItemForm({ price: '0' });
    expect(fieldErrors()).toEqual([]);
    expect(itemRow('Free Balloons')?.textContent).toContain('R0.00');
  });

  it('keeps the form open and says why when saving fails', async () => {
    await open();
    click(button('Add Catalog Item'));
    await settle();
    supabase.failingTables.add('catalog_items');
    await submitItemForm({ name: 'Stretch Tent', price: '1200', kind: 'equipment' });

    expect(alertText()).toBe('Could not save the Catalog Item: connection lost');
    expect(itemForm().querySelector<HTMLInputElement>('[name="name"]')?.value).toBe('Stretch Tent');
  });

  it('edits a Catalog Item, starting from its saved values', async () => {
    await open();
    click(button('Edit', itemRow('Jumping Castle') as HTMLElement));
    await settle();
    const form = itemForm();
    expect(form.textContent).toContain('Edit Catalog Item');
    expect(form.querySelector<HTMLInputElement>('[name="name"]')?.value).toBe('Jumping Castle');
    expect(form.querySelector<HTMLTextAreaElement>('[name="description"]')?.value).toBe('Inflatable castle');
    expect(form.querySelector<HTMLInputElement>('[name="price"]')?.value).toBe('850');
    expect(form.querySelector<HTMLSelectElement>('[name="kind"]')?.value).toBe('equipment');

    await submitItemForm({ name: 'Jumping Castle (large)', price: '900.5' });

    expect(itemRow('Jumping Castle (large)')?.textContent).toContain('R900.50');
    expect(rowTexts().length).toBe(2);
  });

  it('says an edit was not saved when the Admin Role is withdrawn mid-session', async () => {
    const roles: Role[] = ['admin'];
    const fake = new FakeSupabase([{ id: 'u-1', email: 'a@example.com', password: 'pw', roles }])
      .signInAs('a@example.com')
      .withRows('catalog_items', [
        { id: CASTLE, name: 'Jumping Castle', description: null, price: '850.00', kind: 'equipment' },
      ]);
    await open(fake);
    click(button('Edit', itemRow('Jumping Castle') as HTMLElement));
    await settle();
    roles.length = 0;
    await submitItemForm({ price: '900' });

    expect(alertText()).toBe('Could not save the Catalog Item: you may no longer change it');
  });

  it('deactivates a Catalog Item, hiding it, and reactivates it from Show inactive', async () => {
    await open();
    click(button('Deactivate', itemRow('Jumping Castle') as HTMLElement));
    await settle();
    expect(itemRow('Jumping Castle')).toBeNull();

    await toggleShowInactive();
    expect(itemRow('Jumping Castle')?.textContent).toContain('Inactive');
    click(button('Reactivate', itemRow('Jumping Castle') as HTMLElement));
    await settle();
    expect(itemRow('Jumping Castle')?.textContent).not.toContain('Inactive');
    expect(button('Deactivate', itemRow('Jumping Castle') as HTMLElement)).not.toBeNull();
  });

  it('says why a Catalog Item could not be deactivated and leaves it listed', async () => {
    await open();
    supabase.failingTables.add('catalog_items');
    click(button('Deactivate', itemRow('Jumping Castle') as HTMLElement));
    await settle();

    expect(alertText()).toBe('Could not deactivate Jumping Castle: connection lost');
    expect(itemRow('Jumping Castle')?.textContent).toContain('Active');
  });
  function unitsPanel(): HTMLElement {
    const panel = root.querySelector<HTMLElement>('.units-panel');
    if (!panel) {
      throw new Error('Units panel not open');
    }
    return panel;
  }

  function unitRows(): string[] {
    return rowTexts('.units-panel tbody tr');
  }

  async function openUnits(name: string): Promise<void> {
    click(button('Units', itemRow(name) as HTMLElement));
    await settle();
  }

  function unitRow(label: string): HTMLTableRowElement {
    const row = [...unitsPanel().querySelectorAll<HTMLTableRowElement>('tbody tr')].find((candidate) =>
      candidate.textContent?.includes(label),
    );
    if (!row) {
      throw new Error(`Unit ${label} not listed`);
    }
    return row;
  }

  async function submitUnit(label: string): Promise<void> {
    const form = unitsPanel().querySelector<HTMLFormElement>('form.unit-form') as HTMLFormElement;
    setField(form, 'label', label);
    form.dispatchEvent(new Event('submit'));
    await settle();
  }

  it('lists the active Units of a Catalog Item, and the inactive ones under Show inactive', async () => {
    await open();
    await openUnits('Jumping Castle');
    expect(unitsPanel().textContent).toContain('Jumping Castle');
    expect(unitRows().length).toBe(2);
    expect(unitRows()[0]).toContain('Castle 1');
    expect(unitsPanel().textContent).not.toContain('Castle 3');

    await toggleShowInactive();
    expect(unitRows().length).toBe(3);
    expect(unitRow('Castle 3').textContent).toContain('Inactive');
  });

  it('says a Catalog Item has no Units yet', async () => {
    await open();
    await openUnits('Mobile Fridge');
    expect(unitsPanel().textContent).toContain('No Units yet.');
  });

  it('adds a Unit to a Catalog Item, updating the Unit count', async () => {
    await open();
    await openUnits('Mobile Fridge');
    await submitUnit('  Fridge 1 ');

    expect(unitRows().length).toBe(1);
    expect(unitRows()[0]).toContain('Fridge 1');
    expect(itemRow('Mobile Fridge')?.querySelectorAll('td')[3].textContent?.trim()).toBe('1');
    expect(supabase.rows('units').some((row) => row['catalog_item_id'] === FRIDGE && row['label'] === 'Fridge 1')).toBeTrue();
  });

  it('asks for a Unit label before adding', async () => {
    await open();
    await openUnits('Mobile Fridge');
    await submitUnit('   ');
    expect(fieldErrors()).toEqual(['Enter a label.']);
    expect(supabase.rows('units').length).toBe(3);
  });

  it('says why a Unit could not be added', async () => {
    await open();
    await openUnits('Mobile Fridge');
    supabase.failingTables.add('units');
    await submitUnit('Fridge 1');
    expect(alertText()).toBe('Could not add the Unit: connection lost');
  });

  it('deactivates a Unit, hiding it, and reactivates it from Show inactive', async () => {
    await open();
    await openUnits('Jumping Castle');
    click(button('Deactivate', unitRow('Castle 2')));
    await settle();
    expect(unitRows().length).toBe(1);
    expect(itemRow('Jumping Castle')?.querySelectorAll('td')[3].textContent?.trim()).toBe('1');

    await toggleShowInactive();
    expect(unitRow('Castle 2').textContent).toContain('Inactive');
    click(button('Reactivate', unitRow('Castle 2')));
    await settle();
    expect(unitRow('Castle 2').textContent).not.toContain('Inactive');
    expect(supabase.rows('units').find((row) => row['id'] === 'u-2')?.['is_active']).toBeTrue();
  });

  it('says why a Unit could not be deactivated', async () => {
    await open();
    await openUnits('Jumping Castle');
    supabase.failingTables.add('units');
    click(button('Deactivate', unitRow('Castle 2')));
    await settle();
    expect(alertText()).toBe('Could not deactivate Castle 2: connection lost');
  });

  it('closes the Units panel', async () => {
    await open();
    await openUnits('Jumping Castle');
    click(button('Close', unitsPanel()));
    await settle();
    expect(root.querySelector('.units-panel')).toBeNull();
  });
});
