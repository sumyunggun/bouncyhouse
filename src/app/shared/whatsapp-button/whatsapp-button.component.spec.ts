import { ComponentFixture, TestBed } from '@angular/core/testing';

import { FakeSupabase } from '../../core/testing/fake-supabase';
import { WhatsappButtonComponent } from './whatsapp-button.component';

describe('WhatsappButtonComponent', () => {
  function setup(supabase: FakeSupabase): ComponentFixture<WhatsappButtonComponent> {
    TestBed.configureTestingModule({
      imports: [WhatsappButtonComponent],
      providers: [supabase.provider()],
    });
    const fixture = TestBed.createComponent(WhatsappButtonComponent);
    fixture.detectChanges();
    return fixture;
  }

  async function settled(fixture: ComponentFixture<WhatsappButtonComponent>): Promise<HTMLAnchorElement | null> {
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('a');
  }

  it('opens a wa.me chat with the WhatsApp number from Settings, pre-filled with the generic opener', async () => {
    const link = await settled(setup(new FakeSupabase().withSetting('whatsapp_number', '27000000000')));

    const target = new URL(link?.href ?? '');
    expect(target.origin + target.pathname).toBe('https://wa.me/27000000000');
    expect(target.searchParams.get('text')).toBe("Hi! I'd like to ask about bouncyhouse rentals.");
    expect(link?.target).toBe('_blank');
  });

  it('is hidden when no WhatsApp number is set', async () => {
    expect(await settled(setup(new FakeSupabase()))).toBeNull();
  });

  it('is hidden when the WhatsApp number setting is inactive, even to an Admin who can read it', async () => {
    const supabase = FakeSupabase.signedInWith(['admin']).withSetting('whatsapp_number', '27000000000', false);

    expect(await settled(setup(supabase))).toBeNull();
  });

  it('is hidden when the setting cannot be read', async () => {
    const supabase = new FakeSupabase().withSetting('whatsapp_number', '27000000000');
    supabase.settingsQueryFails = true;

    expect(await settled(setup(supabase))).toBeNull();
  });

  it('does not hold up rendering while the number loads', () => {
    const fixture = setup(new FakeSupabase().withSetting('whatsapp_number', '27000000000'));

    expect(fixture.nativeElement.querySelector('a')).toBeNull();
  });

  it('reads the number once per session, however often the button is shown', async () => {
    const supabase = new FakeSupabase().withSetting('whatsapp_number', '27000000000');
    await settled(setup(supabase));
    const again = TestBed.createComponent(WhatsappButtonComponent);
    again.detectChanges();

    expect(await settled(again)).not.toBeNull();
    expect(supabase.settingsReadCount).toBe(1);
  });
});
