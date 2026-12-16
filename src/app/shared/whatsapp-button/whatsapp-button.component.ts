import { Component, computed, inject } from '@angular/core';
import { WhatsappNumberService } from '../../core/whatsapp-number.service';

// Persistent wa.me click-to-chat button, shown on every storefront page
// alongside the forms, not replacing them (docs/spec.md §3, §5). No
// Business API: a plain wa.me link to the WhatsApp number Admin sets in
// Settings, pre-filled with a generic opener. Hidden while the number
// loads, and when none is set.
const GENERIC_OPENER = "Hi! I'd like to ask about bouncyhouse rentals.";

@Component({
  selector: 'app-whatsapp-button',
  standalone: true,
  imports: [],
  templateUrl: './whatsapp-button.component.html',
  styleUrl: './whatsapp-button.component.css',
})
export class WhatsappButtonComponent {
  private readonly whatsappNumber = inject(WhatsappNumberService);

  readonly href = computed(() => {
    const number = this.whatsappNumber.number();
    return number ? `https://wa.me/${number}?text=${encodeURIComponent(GENERIC_OPENER)}` : null;
  });

  constructor() {
    void this.whatsappNumber.load();
  }
}
