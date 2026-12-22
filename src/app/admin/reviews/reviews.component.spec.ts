import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ReviewsComponent } from './reviews.component';
import { AuthService, Role } from '../../core/auth.service';
import { FakeSupabase } from '../../core/testing/fake-supabase';

describe('ReviewsComponent', () => {
  let supabase: FakeSupabase;

  function seed(roles: Role[]): void {
    supabase = FakeSupabase.signedInWith(roles);
    supabase.seed('reviews', { id: 'r-pending', booking_id: 'b-1', text: 'The castle was a hit', rating: 5, display_name: 'Karabo M', status: 'pending' });
    supabase.seed('reviews', { id: 'r-approved', booking_id: 'b-2', text: 'Lovely day', rating: 4, status: 'approved' });
    supabase.seed('reviews', { id: 'r-retired', booking_id: 'b-3', text: 'Retired', rating: 2, status: 'pending', is_active: false });
  }

  async function render(): Promise<ComponentFixture<ReviewsComponent>> {
    TestBed.configureTestingModule({ imports: [ReviewsComponent], providers: [supabase.provider()] });
    await TestBed.inject(AuthService).whenReady();
    const fixture = TestBed.createComponent(ReviewsComponent);
    fixture.detectChanges();
    await settle(fixture);
    return fixture;
  }

  async function settle(fixture: ComponentFixture<ReviewsComponent>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function rowFor(fixture: ComponentFixture<ReviewsComponent>, text: string): HTMLTableRowElement {
    const rows = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr'));
    return rows.find((row) => row.textContent?.includes(text)) as HTMLTableRowElement;
  }

  function button(row: HTMLElement, label: string): HTMLButtonElement | undefined {
    return Array.from(row.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
  }

  for (const role of ['content_writer', 'admin'] as const) {
    it(`lists the active Reviews, newest first, for ${role}`, async () => {
      seed([role]);
      const fixture = await render();
      const rows = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr'));
      expect(rows.map((row) => row.querySelector('td')?.textContent?.trim())).toEqual(['No name given', 'Karabo M']);
      expect(fixture.nativeElement.textContent).not.toContain('Retired');
    });
  }

  it('approves a pending Review and saves it', async () => {
    seed(['content_writer']);
    const fixture = await render();
    button(rowFor(fixture, 'The castle was a hit'), 'Approve')!.click();
    await settle(fixture);

    expect(supabase.tables.reviews.find((r) => r['id'] === 'r-pending')!['status']).toBe('approved');
    const row = rowFor(fixture, 'The castle was a hit');
    expect(row.textContent).toContain('approved');
    expect(button(row, 'Approve')).toBeUndefined();
  });

  it('rejects a Review and saves it', async () => {
    seed(['content_writer']);
    const fixture = await render();
    button(rowFor(fixture, 'Lovely day'), 'Reject')!.click();
    await settle(fixture);

    expect(supabase.tables.reviews.find((r) => r['id'] === 'r-approved')!['status']).toBe('rejected');
  });

  it('keeps the status and says so when the change is not saved', async () => {
    seed(['content_writer']);
    const fixture = await render();
    supabase.failingTables.add('reviews');
    button(rowFor(fixture, 'The castle was a hit'), 'Approve')!.click();
    await settle(fixture);

    const row = rowFor(fixture, 'The castle was a hit');
    expect(row.textContent).toContain('Could not approve this review. Try again.');
    expect(row.textContent).toContain('pending');
    expect(supabase.tables.reviews.find((r) => r['id'] === 'r-pending')!['status']).toBe('pending');
  });

  it('offers to try again when the Reviews cannot be read', async () => {
    seed(['content_writer']);
    supabase.failingTables.add('reviews');
    const fixture = await render();
    expect(fixture.nativeElement.textContent).toContain('Could not load reviews.');

    supabase.failingTables.delete('reviews');
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    await settle(fixture);
    expect(rowFor(fixture, 'Lovely day')).toBeDefined();
  });

  it('says so when there are no Reviews yet', async () => {
    supabase = FakeSupabase.signedInWith(['content_writer']);
    const fixture = await render();
    expect(fixture.nativeElement.textContent).toContain('No reviews yet.');
  });
});
