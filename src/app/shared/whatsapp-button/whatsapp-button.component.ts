import { Component } from '@angular/core';

// Persistent wa.me click-to-chat button, shown on every page alongside the
// forms, not replacing them (docs/spec.md §3, §5). No Business API — a
// plain wa.me link, pre-filled with a generic opener.
//
// TODO: the phone number is a placeholder. docs/spec.md §2 models it as a
// Setting (key: whatsapp_number, Admin-only) — once Settings has an admin
// UI and a public read endpoint (out of scope this phase), fetch it from
// there instead of hardcoding it here.
const PLACEHOLDER_WHATSAPP_NUMBER = '27000000000';
const GENERIC_OPENER = "Hi! I'd like to ask about bouncyhouse rentals.";

@Component({
  selector: 'app-whatsapp-button',
  standalone: true,
  imports: [],
  templateUrl: './whatsapp-button.component.html',
  styleUrl: './whatsapp-button.component.css',
})
export class WhatsappButtonComponent {
  readonly href = `https://wa.me/${PLACEHOLDER_WHATSAPP_NUMBER}?text=${encodeURIComponent(GENERIC_OPENER)}`;
}
