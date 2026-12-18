import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { ADMIN_ROUTES } from '../admin.routes';
import { AuthService, Role } from '../../core/auth.service';
import { FakeSupabase } from '../../core/testing/fake-supabase';
import { WhatsappNumberService } from '../../core/whatsapp-number.service';
import { SettingsComponent } from './settings.component';

describe('SettingsComponent', () => {
  async function open(supabase: FakeSupabase): Promise<ComponentFixture<SettingsComponent>> {
    TestBed.configureTestingModule({
      imports: [SettingsComponent],
      providers: [supabase.provider()],
    });
    const fixture = TestBed.createComponent(SettingsComponent);
    await settle(fixture);
    return fixture;
  }

  async function settle(fixture: ComponentFixture<SettingsComponent>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function field(fixture: ComponentFixture<SettingsComponent>): HTMLInputElement {
    return fixture.nativeElement.querySelector('#whatsapp-number');
  }

  function saveButton(fixture: ComponentFixture<SettingsComponent>): HTMLButtonElement {
    return fixture.nativeElement.querySelector('button[type="submit"]');
  }

  async function submit(fixture: ComponentFixture<SettingsComponent>, value: string): Promise<void> {
    field(fixture).value = value;
    field(fixture).dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    await settle(fixture);
  }

  function message(fixture: ComponentFixture<SettingsComponent>): string {
    return fixture.nativeElement.querySelector('[role="status"]')?.textContent.trim() ?? '';
  }

  const admin = () => FakeSupabase.signedInWith(['admin']);

  describe('as Admin', () => {
    it('shows the current WhatsApp number', async () => {
      const fixture = await open(admin().withSetting('whatsapp_number', '27000000000'));

      expect(field(fixture).value).toBe('+27000000000');
      expect(field(fixture).disabled).toBeFalse();
    });

    it('starts empty when no number is set', async () => {
      const fixture = await open(admin());

      expect(field(fixture).value).toBe('');
    });

    it('saves a South African number in the form wa.me needs, and the storefront button uses it', async () => {
      const supabase = admin().withSetting('whatsapp_number', '27000000000');
      const fixture = await open(supabase);

      await submit(fixture, '082 000 0000');

      expect(supabase.settings).toEqual([
        { key: 'whatsapp_number', value: '27820000000', is_active: true },
      ]);
      expect(message(fixture)).toBe('Saved.');
      expect(field(fixture).value).toBe('+27820000000');
      expect(TestBed.inject(WhatsappNumberService).number()).toBe('27820000000');
    });

    it('creates the setting when there was none', async () => {
      const supabase = admin();
      const fixture = await open(supabase);

      await submit(fixture, '+27 82 000 0000');

      expect(supabase.settings).toEqual([
        { key: 'whatsapp_number', value: '27820000000', is_active: true },
      ]);
    });

    it('refuses a number that is not a valid phone number, and stores nothing', async () => {
      const supabase = admin().withSetting('whatsapp_number', '27000000000');
      const fixture = await open(supabase);

      await submit(fixture, '082 000');

      expect(message(fixture)).toContain('valid');
      expect(supabase.settings).toEqual([
        { key: 'whatsapp_number', value: '27000000000', is_active: true },
      ]);
    });

    it('clears the number by deactivating the setting, which hides the storefront button', async () => {
      const supabase = admin().withSetting('whatsapp_number', '27000000000');
      const fixture = await open(supabase);

      await submit(fixture, '');

      expect(supabase.settings).toEqual([{ key: 'whatsapp_number', value: '', is_active: false }]);
      expect(message(fixture)).toBe('Saved. The WhatsApp button is hidden until a number is set.');
      expect(TestBed.inject(WhatsappNumberService).number()).toBeNull();
    });

    it('says so when the save fails', async () => {
      const supabase = admin().withSetting('whatsapp_number', '27000000000');
      const fixture = await open(supabase);
      supabase.settingsQueryFails = true;

      await submit(fixture, '082 000 0000');

      expect(message(fixture)).toContain('Could not save');
    });
  });

  describe('when the number cannot be read', () => {
    const failing = () => {
      const supabase = admin().withSetting('whatsapp_number', '27000000000');
      supabase.settingsQueryFails = true;
      return supabase;
    };

    it('shows an error and does not let Save overwrite the stored number', async () => {
      const supabase = failing();
      const fixture = await open(supabase);
      supabase.settingsQueryFails = false;

      expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain(
        'Could not load the WhatsApp number',
      );
      expect(field(fixture).disabled).toBeTrue();
      expect(saveButton(fixture).disabled).toBeTrue();

      await submit(fixture, '');

      expect(supabase.settings).toEqual([
        { key: 'whatsapp_number', value: '27000000000', is_active: true },
      ]);
    });

    it('reads again on Try again', async () => {
      const supabase = failing();
      const fixture = await open(supabase);
      supabase.settingsQueryFails = false;

      fixture.nativeElement.querySelector('[role="alert"] button').click();
      await settle(fixture);

      expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
      expect(field(fixture).value).toBe('+27000000000');
      expect(saveButton(fixture).disabled).toBeFalse();
    });

    it('reads again the next time the number is wanted in the session', async () => {
      const supabase = failing();
      await open(supabase);
      supabase.settingsQueryFails = false;

      const service = TestBed.inject(WhatsappNumberService);
      await service.load();

      expect(service.number()).toBe('27000000000');
    });
  });

  it('takes no typing or Save while the number is loading', async () => {
    const supabase = admin().withSetting('whatsapp_number', '27000000000');
    TestBed.configureTestingModule({ imports: [SettingsComponent], providers: [supabase.provider()] });
    await TestBed.inject(AuthService).whenReady();
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    expect(field(fixture).disabled).toBeTrue();
    expect(saveButton(fixture).disabled).toBeTrue();

    await settle(fixture);

    expect(field(fixture).disabled).toBeFalse();
    expect(field(fixture).value).toBe('+27000000000');
  });

  describe('as non-Admin staff', () => {
    it('shows Settings read-only and changes nothing on submit', async () => {
      const supabase = FakeSupabase.signedInWith(['content_writer']).withSetting(
        'whatsapp_number',
        '27000000000',
      );
      const fixture = await open(supabase);

      expect(field(fixture).disabled).toBeTrue();
      expect(saveButton(fixture).disabled).toBeTrue();
      expect(fixture.nativeElement.textContent).toContain('Only Admin can change Settings.');

      await submit(fixture, '082 000 0000');

      expect(supabase.settings).toEqual([
        { key: 'whatsapp_number', value: '27000000000', is_active: true },
      ]);
    });

    for (const roles of [['content_writer'], ['accounting'], ['content_writer', 'accounting']] as Role[][]) {
      it(`keeps ${roles.join(' + ')} out of /admin/settings`, async () => {
        TestBed.configureTestingModule({
          providers: [provideRouter([{ path: 'admin', children: ADMIN_ROUTES }]), FakeSupabase.signedInWith(roles).provider()],
        });
        const harness = await RouterTestingHarness.create();
        await harness.navigateByUrl('/admin/settings');

        expect(TestBed.inject(Router).url).toBe('/admin');
      });
    }
  });
});
