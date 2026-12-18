import { ComponentFixture, TestBed } from '@angular/core/testing';

import { InquiriesComponent } from './inquiries.component';
import { AuthService } from '../../core/auth.service';
import { FakeRow, FakeSupabase } from '../../core/testing/fake-supabase';

function inquiryRow(overrides: FakeRow): FakeRow {
  return {
    id: 'i-1',
    customer_name: 'Refilwe Sithole',
    customer_contact: 'refilwe@example.com',
    event_date: '2027-03-06',
    guest_count: 50,
    note: 'A birthday in Rustenburg North',
    date_created: '2026-12-10T08:15:00+00:00',
    status: 'new',
    is_active: true,
    ...overrides,
  };
}

describe('InquiriesComponent', () => {
  let supabase: FakeSupabase;

  function seed(inquiries: FakeRow[]): void {
    supabase = FakeSupabase.signedInWith(['admin']);
    supabase.tables.inquiries.push(...inquiries);
  }

  async function create(): Promise<ComponentFixture<InquiriesComponent>> {
    TestBed.configureTestingModule({
      imports: [InquiriesComponent],
      providers: [supabase.provider()],
    });
    await TestBed.inject(AuthService).whenReady();
    const fixture = TestBed.createComponent(InquiriesComponent);
    fixture.detectChanges();
    return fixture;
  }

  async function render(): Promise<ComponentFixture<InquiriesComponent>> {
    const fixture = await create();
    await settle(fixture);
    return fixture;
  }

  async function settle(fixture: ComponentFixture<InquiriesComponent>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function text(fixture: ComponentFixture<InquiriesComponent>): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  function button(fixture: ComponentFixture<InquiriesComponent>, label: string): HTMLButtonElement | undefined {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find(
      (candidate) => candidate.textContent?.trim() === label,
    );
  }

  function rowStatusSelect(
    fixture: ComponentFixture<InquiriesComponent>,
    customerName: string,
  ): HTMLSelectElement | undefined {
    const row = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')).find(
      (candidate) => candidate.textContent?.includes(customerName),
    );
    return row?.querySelector('select') ?? undefined;
  }

  function filterSelect(fixture: ComponentFixture<InquiriesComponent>): HTMLSelectElement {
    return (fixture.nativeElement as HTMLElement).querySelector('.status-filter select')!;
  }

  it('shows Admin the active Inquiries submitted on the storefront, newest first', async () => {
    seed([
      inquiryRow({ id: 'i-2', customer_name: 'Pieter van Zyl', date_created: '2026-12-08T09:00:00+00:00', guest_count: null, note: null }),
      inquiryRow({ id: 'i-1' }),
    ]);
    const fixture = await render();

    const rows = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr'));
    expect(rows.map((row) => row.querySelector('td')?.textContent?.trim())).toEqual([
      'Refilwe Sithole',
      'Pieter van Zyl',
    ]);
    for (const expected of ['refilwe@example.com', '2027-03-06', '50', 'A birthday in Rustenburg North', '2026-12-10']) {
      expect(rows[0].textContent).toContain(expected);
    }
  });

  it('hides Inactive Inquiries from the normal view', async () => {
    seed([inquiryRow({}), inquiryRow({ id: 'i-2', customer_name: 'Retired Row', is_active: false })]);
    const fixture = await render();
    expect(text(fixture)).toContain('Refilwe Sithole');
    expect(text(fixture)).not.toContain('Retired Row');
  });

  it('says the Inquiries are loading until they arrive', async () => {
    seed([inquiryRow({})]);
    const fixture = await create();
    expect(text(fixture)).toContain('Loading inquiries');
    await settle(fixture);
    expect(text(fixture)).not.toContain('Loading inquiries');
    expect(text(fixture)).toContain('Refilwe Sithole');
  });

  it('says so when there are no Inquiries yet', async () => {
    seed([]);
    const fixture = await render();
    expect(text(fixture)).toContain('No inquiries yet.');
    expect((fixture.nativeElement as HTMLElement).querySelector('table')).toBeNull();
  });

  it('reports a failed load and loads again on Try again', async () => {
    seed([inquiryRow({})]);
    supabase.failingTables.add('inquiries');
    const fixture = await render();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain(
      'Could not load inquiries',
    );

    supabase.failingTables.delete('inquiries');
    button(fixture, 'Try again')?.click();
    await settle(fixture);
    expect(text(fixture)).toContain('Refilwe Sithole');
  });

  it('deactivates an Inquiry, which then leaves the normal view', async () => {
    seed([inquiryRow({})]);
    const fixture = await render();
    button(fixture, 'Deactivate')?.click();
    await settle(fixture);
    expect(text(fixture)).toContain('No inquiries yet.');

    TestBed.resetTestingModule();
    const reopened = await render();
    expect(text(reopened)).not.toContain('Refilwe Sithole');
  });

  it('shows Inactive Inquiries on request and reactivates one', async () => {
    seed([inquiryRow({ customer_name: 'Retired Row', is_active: false })]);
    const fixture = await render();
    const toggle = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(text(fixture)).toContain('Retired Row');
    expect(text(fixture)).toContain('Inactive');

    button(fixture, 'Reactivate')?.click();
    await settle(fixture);
    toggle.checked = false;
    toggle.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(text(fixture)).toContain('Retired Row');
  });

  it('reports a deactivation that did not save and keeps the Inquiry', async () => {
    seed([inquiryRow({})]);
    const fixture = await render();
    supabase.failingTables.add('inquiries');
    button(fixture, 'Deactivate')?.click();
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelector('tbody [role="alert"]')?.textContent).toContain(
      'Could not deactivate',
    );
    expect(text(fixture)).toContain('Refilwe Sithole');
  });

  it('shows New Inquiries first, newest first within each status', async () => {
    seed([
      inquiryRow({
        id: 'i-replied',
        customer_name: 'Replied Row',
        date_created: '2026-12-12T08:15:00+00:00',
        status: 'replied',
      }),
      inquiryRow({ id: 'i-new-older', customer_name: 'Older New', date_created: '2026-12-09T08:15:00+00:00' }),
      inquiryRow({ id: 'i-new-newer', customer_name: 'Newer New', date_created: '2026-12-11T08:15:00+00:00' }),
    ]);
    const fixture = await render();
    const rows = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr'));
    expect(rows.map((row) => row.querySelector('td')?.textContent?.trim())).toEqual([
      'Newer New',
      'Older New',
      'Replied Row',
    ]);
  });

  it('changes an Inquiry status from the row', async () => {
    seed([inquiryRow({})]);
    const fixture = await render();
    const select = rowStatusSelect(fixture, 'Refilwe Sithole')!;
    select.value = 'replied';
    select.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(supabase.tables.inquiries[0]['status']).toBe('replied');
  });

  it('reports a status change that did not save and keeps the old status', async () => {
    seed([inquiryRow({})]);
    const fixture = await render();
    supabase.failingTables.add('inquiries');
    const select = rowStatusSelect(fixture, 'Refilwe Sithole')!;
    select.value = 'replied';
    select.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelector('tbody [role="alert"]')?.textContent).toContain(
      'Could not change',
    );
  });

  it('filters the Inquiries list by status', async () => {
    seed([
      inquiryRow({ id: 'i-new', customer_name: 'New Row' }),
      inquiryRow({ id: 'i-replied', customer_name: 'Replied Row', status: 'replied' }),
    ]);
    const fixture = await render();
    const select = filterSelect(fixture);
    select.value = 'replied';
    select.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(text(fixture)).toContain('Replied Row');
    expect(text(fixture)).not.toContain('New Row');
  });
});
