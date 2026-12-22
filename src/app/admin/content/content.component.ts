import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import {
  LANDING_IMAGES,
  LANDING_SECTIONS,
  LANDING_TEXT,
  LandingImage,
  LandingSection,
  LandingText,
} from '../../core/landing-content';
import {
  ImageSaveResult,
  LandingContentService,
  StoredContent,
  TextSaveResult,
} from '../../core/landing-content.service';

interface Group {
  section: LandingSection;
  texts: LandingText[];
  images: LandingImage[];
}

const GROUPS: readonly Group[] = LANDING_SECTIONS.map((section) => ({
  section,
  texts: LANDING_TEXT.filter((field) => field.section === section),
  images: LANDING_IMAGES.filter((field) => field.section === section),
}));

const TEXT_MESSAGES: Record<TextSaveResult, string> = {
  saved: 'Saved.',
  blank: 'Enter some text, or use the built-in copy.',
  'too-long': 'Keep it to 2000 characters or fewer.',
  failed: 'Could not save. Try again.',
};

const IMAGE_MESSAGES: Record<ImageSaveResult, string> = {
  saved: 'Saved.',
  'invalid-type': 'Choose a PNG, JPEG or WebP image.',
  'too-large': 'Choose an image of 2 MB or less.',
  failed: 'Could not save. Try again.',
};

// Content (GLOSSARY.md "Content"): the landing page's copy and pictures,
// one field per section_key in core/landing-content/. Admin and Content
// Writer edit them here (admin-sections.ts, and RLS on content and the
// landing-images bucket); anyone else who reaches it sees the fields
// read-only. Text is saved and shown exactly as typed, never as HTML.
// "Use built-in copy" deactivates the row, so the page falls back to its
// bundled copy or placeholder; saving again reactivates it.
@Component({
  selector: 'app-admin-content',
  imports: [DatePipe, FormsModule],
  templateUrl: './content.component.html',
  styleUrl: './content.component.css',
})
export class ContentComponent {
  private readonly auth = inject(AuthService);
  readonly content = inject(LandingContentService);

  readonly groups = GROUPS;
  readonly canEdit = computed(() => this.auth.roles().some((role) => role === 'admin' || role === 'content_writer'));
  // Until the stored rows have been read, Save could overwrite them unseen.
  readonly loadState = signal<'loading' | 'error' | 'ready'>('loading');
  readonly editable = computed(() => this.canEdit() && this.loadState() === 'ready');
  readonly stored = signal<ReadonlyMap<string, StoredContent>>(new Map());
  readonly busy = signal<ReadonlySet<string>>(new Set());
  readonly messages = signal<Partial<Record<string, string>>>({});
  drafts: Partial<Record<string, string>> = {};

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    this.loadState.set('loading');
    await this.auth.whenReady();
    if (await this.refresh()) {
      this.drafts = Object.fromEntries(LANDING_TEXT.map((field) => [field.key, this.current(field)]));
      this.loadState.set('ready');
    } else {
      this.loadState.set('error');
    }
  }

  // The active stored value, else the built-in copy.
  current(field: LandingText): string {
    const row = this.stored().get(field.key);
    return row?.isActive ? row.value : field.text;
  }

  // The active row, if any: the page shows its value.
  activeRow(field: LandingText | LandingImage): StoredContent | null {
    const row = this.stored().get(field.key);
    return row?.isActive ? row : null;
  }

  async saveText(field: LandingText): Promise<void> {
    await this.run(field.key, async () => {
      const result = await this.content.saveText(field, this.drafts[field.key] ?? '');
      if (result === 'saved') {
        this.drafts[field.key] = this.content.text(field);
      }
      return TEXT_MESSAGES[result];
    });
  }

  async replaceImage(field: LandingImage, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }
    await this.run(field.key, async () => IMAGE_MESSAGES[await this.content.replaceImage(field, file)]);
    input.value = '';
  }

  async restoreDefault(field: LandingText | LandingImage): Promise<void> {
    await this.run(field.key, async () => {
      if (!(await this.content.restoreDefault(field))) {
        return 'Could not save. Try again.';
      }
      if ('text' in field) {
        this.drafts[field.key] = field.text;
      }
      return 'Saved.';
    });
  }

  isBusy(key: string): boolean {
    return this.busy().has(key);
  }

  private async run(key: string, action: () => Promise<string>): Promise<void> {
    if (!this.editable() || this.isBusy(key)) {
      return;
    }
    this.busy.update((keys) => new Set(keys).add(key));
    this.messages.update((messages) => ({ ...messages, [key]: '' }));
    const message = await action();
    await this.refresh();
    this.busy.update((keys) => {
      const rest = new Set(keys);
      rest.delete(key);
      return rest;
    });
    this.messages.update((messages) => ({ ...messages, [key]: message }));
  }

  private async refresh(): Promise<boolean> {
    try {
      const rows = await this.content.loadForEditing();
      this.stored.set(new Map(rows.map((row) => [row.sectionKey, row])));
      return true;
    } catch {
      return false;
    }
  }
}
