import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';

// Setting — db/schema/settings.ts. key/value row, Admin-only. This phase:
// WhatsApp number field only (docs/spec.md §2/§5, wayfinder #5/#14), save
// action stubbed — no Supabase client call yet.
@Component({
  selector: 'app-admin-settings',
  imports: [FormsModule],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css',
})
export class SettingsComponent {
  whatsappNumber = '+27 71 234 5678';
  savedMessage = '';

  save(): void {
    // TODO: persist to Supabase `settings` (key: 'whatsapp_number') once
    // the Supabase client is wired up — stubbed for Phase 2b.
    this.savedMessage = 'Saved (stub — not yet persisted).';
  }
}
