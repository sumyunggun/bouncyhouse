import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { WhatsappNumberService } from '../../core/whatsapp-number.service';

// Settings (GLOSSARY.md "Setting"): business-wide values only Admin
// changes. For now, the WhatsApp number the storefront's wa.me button uses
// (docs/spec.md §5). The section is Admin-only in admin-sections.ts and in
// RLS; the form is read-only for anyone else who reaches it.
@Component({
  selector: 'app-admin-settings',
  imports: [FormsModule],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css',
})
export class SettingsComponent {
  private readonly auth = inject(AuthService);
  private readonly whatsapp = inject(WhatsappNumberService);

  readonly canEdit = computed(() => this.auth.roles().includes('admin'));
  // Until the stored number has been read, Save could overwrite it unseen.
  readonly loadState = signal<'loading' | 'error' | 'ready'>('loading');
  readonly editable = computed(() => this.canEdit() && this.loadState() === 'ready');
  readonly saving = signal(false);
  readonly message = signal('');
  whatsappNumber = '';

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    this.loadState.set('loading');
    const [, read] = await Promise.all([this.auth.whenReady(), this.whatsapp.load()]);
    if (read) {
      this.showSaved();
    }
    this.loadState.set(read ? 'ready' : 'error');
  }

  async save(): Promise<void> {
    if (!this.editable() || this.saving()) {
      return;
    }
    this.saving.set(true);
    this.message.set('');
    const result = await this.whatsapp.save(this.whatsappNumber);
    this.saving.set(false);
    if (result === 'invalid') {
      this.message.set(
        'Enter a valid phone number: with its country code (+27 82 000 0000) or as a South African number (082 000 0000).',
      );
    } else if (result === 'failed') {
      this.message.set('Could not save the WhatsApp number. Try again.');
    } else {
      this.showSaved();
      this.message.set(
        this.whatsapp.number() ? 'Saved.' : 'Saved. The WhatsApp button is hidden until a number is set.',
      );
    }
  }

  private showSaved(): void {
    const number = this.whatsapp.number();
    this.whatsappNumber = number ? `+${number}` : '';
  }
}
