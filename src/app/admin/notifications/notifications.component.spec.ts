import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { ADMIN_ROUTES } from '../admin.routes';
import { Role } from '../../core/auth.service';
import { FakeSupabase } from '../../core/testing/fake-supabase';
import { NotificationsComponent } from './notifications.component';

describe('NotificationsComponent', () => {
  async function open(supabase: FakeSupabase): Promise<ComponentFixture<NotificationsComponent>> {
    TestBed.configureTestingModule({ imports: [NotificationsComponent], providers: [supabase.provider()] });
    const fixture = TestBed.createComponent(NotificationsComponent);
    await settle(fixture);
    return fixture;
  }

  async function settle(fixture: ComponentFixture<NotificationsComponent>): Promise<void> {
    for (let i = 0; i < 2; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
    fixture.detectChanges();
  }

  const checkbox = (fixture: ComponentFixture<NotificationsComponent>): HTMLInputElement =>
    fixture.nativeElement.querySelector('#notify-new-items');

  const saveButton = (fixture: ComponentFixture<NotificationsComponent>): HTMLButtonElement =>
    fixture.nativeElement.querySelector('button[type="submit"]');

  const text = (fixture: ComponentFixture<NotificationsComponent>, selector: string): string =>
    fixture.nativeElement.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim() ?? '';

  async function choose(fixture: ComponentFixture<NotificationsComponent>, on: boolean): Promise<void> {
    if (checkbox(fixture).checked !== on) {
      checkbox(fixture).click();
    }
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    await settle(fixture);
  }

  const ownChoice = (supabase: FakeSupabase) =>
    supabase.tables.staff_accounts.find((row) => row['id'] === 'u-staff')?.['notify_new_items'] ?? null;

  it('shows notifications on by default for an Admin', async () => {
    const fixture = await open(FakeSupabase.signedInWith(['admin']));

    expect(checkbox(fixture).checked).toBeTrue();
    expect(checkbox(fixture).disabled).toBeFalse();
    expect(text(fixture, '.notifications-current')).toContain('are on for your account');
  });

  for (const roles of [['content_writer'], ['accounting'], ['content_writer', 'accounting']] as Role[][]) {
    it(`shows notifications off by default for ${roles.join(' + ')}`, async () => {
      const fixture = await open(FakeSupabase.signedInWith(roles));

      expect(checkbox(fixture).checked).toBeFalse();
      expect(text(fixture, '.notifications-current')).toContain('are off for your account');
    });
  }

  it('shows a choice the account made earlier', async () => {
    const supabase = FakeSupabase.signedInWith(['admin']).withRows('staff_accounts', [
      { id: 'u-staff', email: 'staff@example.com', notify_new_items: false },
    ]);
    const fixture = await open(supabase);

    expect(checkbox(fixture).checked).toBeFalse();
  });

  it('lets a Content Writer switch its own notifications on', async () => {
    const supabase = FakeSupabase.signedInWith(['content_writer']);
    const fixture = await open(supabase);

    await choose(fixture, true);

    expect(ownChoice(supabase)).toBeTrue();
    expect(text(fixture, '[role="status"]')).toBe('Saved. You will get these emails.');
    expect(text(fixture, '.notifications-current')).toContain('are on for your account');
  });

  it('lets an Admin switch its own notifications off', async () => {
    const supabase = FakeSupabase.signedInWith(['admin']);
    const fixture = await open(supabase);

    await choose(fixture, false);

    expect(ownChoice(supabase)).toBeFalse();
    expect(text(fixture, '[role="status"]')).toBe('Saved. You will not get these emails.');
    expect(checkbox(fixture).checked).toBeFalse();
  });

  it('says so when the save fails, and keeps showing the saved state', async () => {
    const supabase = FakeSupabase.signedInWith(['accounting']);
    const fixture = await open(supabase);
    supabase.failingTables.add('staff_accounts');

    await choose(fixture, true);

    expect(text(fixture, '[role="status"]')).toBe('Could not save your notifications. Try again.');
    expect(text(fixture, '.notifications-current')).toContain('are off for your account');
    expect(ownChoice(supabase)).toBeNull();
    expect(saveButton(fixture).disabled).toBeFalse();
  });

  describe('when the current state cannot be read', () => {
    it('shows an error and does not let Save change anything', async () => {
      const supabase = FakeSupabase.signedInWith(['admin']);
      supabase.failingTables.add('staff_accounts');
      const fixture = await open(supabase);
      supabase.failingTables.delete('staff_accounts');

      expect(text(fixture, '[role="alert"]')).toContain('Could not load your notifications');
      expect(checkbox(fixture).disabled).toBeTrue();
      expect(saveButton(fixture).disabled).toBeTrue();
      expect(fixture.nativeElement.querySelector('.notifications-current')).toBeNull();

      fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
      await settle(fixture);

      expect(ownChoice(supabase)).toBeNull();
    });

    it('reads again on Try again', async () => {
      const supabase = FakeSupabase.signedInWith(['admin']);
      supabase.failingTables.add('staff_accounts');
      const fixture = await open(supabase);
      supabase.failingTables.delete('staff_accounts');

      fixture.nativeElement.querySelector('[role="alert"] button').click();
      await settle(fixture);

      expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
      expect(checkbox(fixture).checked).toBeTrue();
      expect(saveButton(fixture).disabled).toBeFalse();
    });
  });

  for (const roles of [['admin'], ['content_writer'], ['accounting']] as Role[][]) {
    it(`opens /admin/notifications for ${roles.join(' + ')}`, async () => {
      TestBed.configureTestingModule({
        providers: [provideRouter([{ path: 'admin', children: ADMIN_ROUTES }]), FakeSupabase.signedInWith(roles).provider()],
      });
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/admin/notifications');

      expect(TestBed.inject(Router).url).toBe('/admin/notifications');
    });
  }
});
