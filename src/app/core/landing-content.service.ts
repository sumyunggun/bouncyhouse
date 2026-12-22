import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import {
  LANDING_IMAGES_BUCKET,
  LANDING_IMAGE_MAX_BYTES,
  LANDING_IMAGE_TYPES,
  LANDING_TEXT_MAX_LENGTH,
  LandingImage,
  LandingText,
} from './landing-content/model';

const LOCALE = 'en';
export type TextSaveResult = 'saved' | 'blank' | 'too-long' | 'failed';
export type ImageSaveResult = 'saved' | 'invalid-type' | 'too-large' | 'failed';

// A content row as the Content section shows it.
export interface StoredContent {
  sectionKey: string;
  value: string;
  isActive: boolean;
  lastEdited: string;
}

interface ContentRow {
  section_key: string;
  value: string;
  is_active: boolean;
  date_created: string;
  date_modified: string | null;
}

// The landing page's copy and images (issue #39). The storefront reads the
// active rows once per session without waiting on them: until they arrive,
// and for any key with no active, non-blank row, text() and imageUrl()
// answer with the field's built-in copy or placeholder, so
// the page never shows a blank. A failed read is not kept: the next load()
// reads again. The Content section edits through here too, so the page the
// editor opens next shows the change.
@Injectable({
  providedIn: 'root',
})
export class LandingContentService {
  private readonly supabase = inject(SupabaseService);
  private readonly values = signal<Partial<Record<string, string>>>({});
  private loaded: Promise<boolean> | null = null;

  load(): Promise<boolean> {
    this.loaded ??= this.read();
    return this.loaded;
  }

  text(field: LandingText): string {
    return this.values()[field.key] ?? field.text;
  }

  // A list field's items, one per non-empty line.
  lines(field: LandingText): string[] {
    return this.text(field)
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
  }

  imageUrl(field: LandingImage): string {
    const name = this.values()[field.key];
    return name
      ? this.supabase.client.storage.from(LANDING_IMAGES_BUCKET).getPublicUrl(name).data.publicUrl
      : field.placeholder;
  }

  // Every row, inactive ones included, for the staff who manage them.
  async loadForEditing(): Promise<StoredContent[]> {
    const { data, error } = await this.supabase.client
      .from('content')
      .select('section_key, value, is_active, date_created, date_modified')
      .eq('locale', LOCALE);
    if (error) {
      throw new Error(`Failed to load the landing content: ${error.message}`);
    }
    return ((data ?? []) as ContentRow[]).map((row) => ({
      sectionKey: row.section_key,
      value: row.value,
      isActive: row.is_active,
      lastEdited: row.date_modified ?? row.date_created,
    }));
  }

  async saveText(field: LandingText, input: string): Promise<TextSaveResult> {
    const value = input.trim();
    if (value === '') {
      return 'blank';
    }
    if (value.length > LANDING_TEXT_MAX_LENGTH) {
      return 'too-long';
    }
    return (await this.store(field.key, value)) ? 'saved' : 'failed';
  }

  // Uploads the file under a new name, then points the row at it: the page
  // never names an object that is not stored yet. The old object is kept,
  // so an earlier value in the events log still shows. An upload whose row
  // could not be saved is removed again.
  async replaceImage(field: LandingImage, file: File): Promise<ImageSaveResult> {
    const extension = LANDING_IMAGE_TYPES[file.type];
    if (!extension) {
      return 'invalid-type';
    }
    if (file.size > LANDING_IMAGE_MAX_BYTES) {
      return 'too-large';
    }
    const name = `${field.key}/${crypto.randomUUID()}.${extension}`;
    const bucket = this.supabase.client.storage.from(LANDING_IMAGES_BUCKET);
    try {
      const { error } = await bucket.upload(name, file, { contentType: file.type, upsert: false });
      if (error) {
        return 'failed';
      }
    } catch {
      return 'failed';
    }
    if (await this.store(field.key, name)) {
      return 'saved';
    }
    await bucket.remove([name]).catch(() => undefined);
    return 'failed';
  }

  // Deactivates the row, so the page falls back to its built-in copy or
  // placeholder.
  async restoreDefault(field: LandingText | LandingImage): Promise<boolean> {
    const key = field.key;
    try {
      const { data, error } = await this.supabase.client
        .from('content')
        .update({ is_active: false })
        .eq('section_key', key)
        .eq('locale', LOCALE)
        .select('section_key');
      if (error || (data ?? []).length === 0) {
        return false;
      }
    } catch {
      return false;
    }
    this.values.update((current) => {
      const rest = { ...current };
      delete rest[key];
      return rest;
    });
    return true;
  }

  // Updates the key's row, active again, or adds one when there is none.
  private async store(key: string, value: string): Promise<boolean> {
    try {
      const content = this.supabase.client.from('content');
      const updated = await content
        .update({ value, is_active: true })
        .eq('section_key', key)
        .eq('locale', LOCALE)
        .select('section_key');
      if (updated.error) {
        return false;
      }
      if ((updated.data ?? []).length === 0) {
        const { error } = await this.supabase.client.from('content').insert({ section_key: key, value, locale: LOCALE });
        if (error) {
          return false;
        }
      }
    } catch {
      return false;
    }
    this.values.update((current) => ({ ...current, [key]: value }));
    return true;
  }

  // An editor's session also sees inactive rows, so filter on is_active.
  private async read(): Promise<boolean> {
    try {
      const { data, error } = await this.supabase.client
        .from('content')
        .select('section_key, value')
        .eq('locale', LOCALE)
        .eq('is_active', true);
      if (error) {
        throw new Error(error.message);
      }
      const read: Record<string, string> = {};
      for (const row of (data ?? []) as Pick<ContentRow, 'section_key' | 'value'>[]) {
        if (row.value.trim() !== '') {
          read[row.section_key] = row.value;
        }
      }
      this.values.update((saved) => ({ ...read, ...saved }));
      return true;
    } catch {
      this.loaded = null;
      return false;
    }
  }
}
