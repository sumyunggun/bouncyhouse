import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { normaliseWhatsappNumber, WHATSAPP_NUMBER_KEY } from './whatsapp-number';

export type WhatsappNumberSaveResult = 'saved' | 'invalid' | 'failed';

// The business WhatsApp number, a Setting only Admin changes (docs/spec.md
// §5). The storefront reads it with one small query, once per session,
// without waiting on it: `number` stays null (button hidden) until the
// read returns, and for good if there is no active number. A failed read is
// not kept: the next load() reads again. Admin saves through here too, so the cached number stays current.
@Injectable({
  providedIn: 'root',
})
export class WhatsappNumberService {
  private readonly supabase = inject(SupabaseService);
  private readonly current = signal<string | null>(null);
  private loaded: Promise<boolean> | null = null;
  private saves = 0;

  readonly number = this.current.asReadonly();

  // Resolves false when the number could not be read, which says nothing
  // about whether one is stored.
  load(): Promise<boolean> {
    this.loaded ??= this.read();
    return this.loaded;
  }

  // An empty input clears the number by deactivating the setting.
  async save(input: string): Promise<WhatsappNumberSaveResult> {
    const cleared = input.trim() === '';
    const number = cleared ? '' : normaliseWhatsappNumber(input);
    if (number === null) {
      return 'invalid';
    }
    try {
      const { error } = await this.supabase.client
        .from('settings')
        .upsert({ key: WHATSAPP_NUMBER_KEY, value: number, is_active: !cleared }, { onConflict: 'key' });
      if (error) {
        return 'failed';
      }
    } catch {
      return 'failed';
    }
    this.saves++;
    this.current.set(cleared ? null : number);
    this.loaded = Promise.resolve(true);
    return 'saved';
  }

  // A save made while the read is in flight wins over the read's answer.
  private async read(): Promise<boolean> {
    const savesBefore = this.saves;
    let number: string | null;
    try {
      number = await this.fetchNumber();
    } catch {
      if (this.saves !== savesBefore) {
        return true;
      }
      this.loaded = null;
      return false;
    }
    if (this.saves === savesBefore) {
      this.current.set(number);
    }
    return true;
  }

  // An Admin's session also sees inactive settings, so filter on is_active.
  private async fetchNumber(): Promise<string | null> {
    const { data, error } = await this.supabase.client
      .from('settings')
      .select('value')
      .eq('key', WHATSAPP_NUMBER_KEY)
      .eq('is_active', true)
      .maybeSingle<{ value: string }>();
    if (error) {
      throw new Error(`Failed to load the WhatsApp number: ${error.message}`);
    }
    return data ? normaliseWhatsappNumber(data.value) : null;
  }
}
