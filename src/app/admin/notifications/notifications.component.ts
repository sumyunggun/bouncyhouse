import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../core/supabase.service';

// My notifications (issue #38, docs/email.md): every Staff Account, in any
// Role, switches its own emails about new Bookings and Inquiries on or
// off. The database decides the default (on while the account holds
// Admin) and allows each account to change only its own choice, through
// my_notifications() and set_my_notifications(). Until the current state
// has been read, Save could overwrite it unseen, so the form waits.
@Component({
  selector: 'app-admin-notifications',
  imports: [FormsModule],
  templateUrl: './notifications.component.html',
  styleUrl: './notifications.component.css',
})
export class NotificationsComponent {
  private readonly supabase = inject(SupabaseService);

  readonly loadState = signal<'loading' | 'error' | 'ready'>('loading');
  readonly saved = signal<boolean | null>(null);
  readonly saving = signal(false);
  readonly message = signal('');
  readonly editable = computed(() => this.loadState() === 'ready' && !this.saving());
  readonly enabled = signal(false);

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    this.loadState.set('loading');
    const on = await this.call('my_notifications');
    if (on === null) {
      this.loadState.set('error');
      return;
    }
    this.show(on);
    this.loadState.set('ready');
  }

  async save(): Promise<void> {
    if (!this.editable()) {
      return;
    }
    this.saving.set(true);
    this.message.set('');
    const on = await this.call('set_my_notifications', { enabled: this.enabled() });
    this.saving.set(false);
    if (on === null) {
      this.message.set('Could not save your notifications. Try again.');
      return;
    }
    this.show(on);
    this.message.set(on ? 'Saved. You will get these emails.' : 'Saved. You will not get these emails.');
  }

  private show(on: boolean): void {
    this.saved.set(on);
    this.enabled.set(on);
  }

  // The function's boolean answer, or null when the call failed.
  private async call(name: string, args?: Record<string, unknown>): Promise<boolean | null> {
    try {
      const { data, error } = await this.supabase.client.rpc(name, args);
      return error || typeof data !== 'boolean' ? null : data;
    } catch {
      return null;
    }
  }
}
