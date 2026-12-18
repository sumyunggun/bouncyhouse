import { Component, OnInit, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { FormErrors, validateBookingForm } from '../../core/booking-form-validation';
import { BookingDraftService } from '../../core/booking-draft.service';
import { BookingService } from '../../core/booking.service';
import { DeliveryZoneService } from '../../core/delivery-zone.service';
import { DeliveryZone } from '../../core/delivery-zone.model';

type Step = 'date' | 'zone' | 'contact' | 'review';

const STEPS: { key: Step; title: string; fields: string[] }[] = [
  { key: 'date', title: 'Event date', fields: ['eventDate'] },
  { key: 'zone', title: 'Delivery zone', fields: ['deliveryZoneId'] },
  { key: 'contact', title: 'Contact details', fields: ['customerName', 'customerContact', 'customerEmail'] },
  { key: 'review', title: 'Check and submit', fields: [] },
];

// The booking wizard (docs/spec.md §3): completes the Booking built on the
// products page, one step at a time (date, zone, contact details, then
// submit). The event date and Delivery Zone are the draft's, so they carry
// over from the sidebar and back to it.
@Component({
  selector: 'app-book',
  standalone: true,
  imports: [CurrencyPipe, FormsModule, RouterLink],
  templateUrl: './book.component.html',
  styleUrl: './book.component.css',
})
export class BookComponent implements OnInit {
  private readonly deliveryZoneService = inject(DeliveryZoneService);
  private readonly bookingService = inject(BookingService);
  readonly draft = inject(BookingDraftService);

  readonly steps = STEPS;
  readonly stepIndex = signal(0);
  readonly zones = signal<DeliveryZone[]>([]);
  readonly zonesLoadError = signal(false);
  readonly errors = signal<FormErrors>({});
  readonly submitError = signal<string | null>(null);
  readonly submitting = signal(false);
  readonly submitted = signal(false);

  // Made once, the first time the Customer reaches the review step, so a
  // retried submit (a lost response, a double-click on Submit) carries
  // the same key and submit_booking() treats it as the same attempt, not
  // a second Booking.
  private idempotencyKey: string | null = null;

  contact = {
    customerName: '',
    customerContact: '',
    customerEmail: '',
  };

  ngOnInit(): void {
    this.deliveryZoneService
      .getAll()
      .then((zones) => this.zones.set(zones))
      .catch(() => this.zonesLoadError.set(true));
  }

  get step(): (typeof STEPS)[number] {
    return STEPS[this.stepIndex()];
  }

  chooseZone(id: string): void {
    this.draft.deliveryZone.set(this.zones().find((zone) => zone.id === id) ?? null);
  }

  next(): void {
    const stepErrors = Object.fromEntries(
      Object.entries(this.validate()).filter(([field]) => this.step.fields.includes(field)),
    );
    this.errors.set(stepErrors);
    if (Object.keys(stepErrors).length === 0) {
      this.stepIndex.update((index) => index + 1);
      if (this.step.key === 'review' && this.idempotencyKey === null) {
        this.idempotencyKey = crypto.randomUUID();
      }
    }
  }

  back(): void {
    this.errors.set({});
    this.submitError.set(null);
    this.stepIndex.update((index) => Math.max(0, index - 1));
  }

  async submit(): Promise<void> {
    if (this.submitting()) {
      return;
    }
    this.submitError.set(null);
    const firstInvalid = STEPS.findIndex((step) => step.fields.some((field) => field in this.validate()));
    if (firstInvalid !== -1) {
      this.stepIndex.set(firstInvalid);
      this.next();
      return;
    }

    this.idempotencyKey ??= crypto.randomUUID();
    this.submitting.set(true);
    try {
      await this.bookingService.submit({
        ...this.contact,
        eventDate: this.draft.eventDate(),
        deliveryZoneId: this.draft.deliveryZone()?.id ?? '',
        items: this.draft.lines().map((line) => ({ catalogItemId: line.item.id, quantity: line.quantity })),
        idempotencyKey: this.idempotencyKey,
      });
      this.draft.clear();
      this.idempotencyKey = null;
      this.submitted.set(true);
    } catch {
      this.submitError.set('Something went wrong submitting your booking. Please try again.');
    } finally {
      this.submitting.set(false);
    }
  }

  private validate(): FormErrors {
    return validateBookingForm({
      ...this.contact,
      eventDate: this.draft.eventDate(),
      deliveryZoneId: this.draft.deliveryZone()?.id ?? '',
    });
  }
}
