import { Component, OnInit, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { FormErrors, validateBookingForm } from '../../core/booking-form-validation';
import { AvailabilityService, availabilityProblemText } from '../../core/availability.service';
import { BookingDraftService } from '../../core/booking-draft.service';
import { BookingService, DeliveryZoneUnavailableError, NotEnoughAvailableError } from '../../core/booking.service';
import { DeliveryZoneService } from '../../core/delivery-zone.service';
import { DeliveryZone } from '../../core/delivery-zone.model';

type Step = 'when' | 'contact' | 'review';

const STEPS: { key: Step; title: string; fields: string[] }[] = [
  { key: 'when', title: 'Date and delivery', fields: ['eventDate', 'deliveryZoneId'] },
  { key: 'contact', title: 'Contact details', fields: ['customerName', 'customerContact', 'customerEmail'] },
  { key: 'review', title: 'Check and submit', fields: [] },
];

// The booking wizard (docs/spec.md §3): completes the Booking built on the
// products page, one step at a time (date and zone, contact details, then
// submit). The event date and Delivery Zone are the draft's, so they carry
// over from the sidebar and back to it: a date already chosen is shown,
// not asked for again, and can be changed. Leaving the first step reads
// availability again and stops on any item the date cannot cover;
// submit_booking() has the final say and its refusal is explained.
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
  readonly availability = inject(AvailabilityService);
  readonly problemText = availabilityProblemText;

  readonly steps = STEPS;
  readonly stepIndex = signal(0);
  readonly zones = signal<DeliveryZone[]>([]);
  readonly zonesLoadError = signal(false);
  readonly errors = signal<FormErrors>({});
  readonly submitError = signal<string | null>(null);
  readonly submitting = signal(false);
  readonly submitted = signal(false);
  readonly editingDate = signal(false);
  // Whether to list the items the date cannot cover.
  readonly showProblems = signal(false);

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
    this.editingDate.set(this.draft.eventDate() === '');
    void this.loadZones();
  }

  get step(): (typeof STEPS)[number] {
    return STEPS[this.stepIndex()];
  }

  chooseZone(id: string): void {
    this.draft.deliveryZone.set(this.zones().find((zone) => zone.id === id) ?? null);
  }

  chooseDate(date: string): void {
    this.draft.eventDate.set(date);
    this.showProblems.set(false);
    void this.availability.refresh();
  }

  async next(): Promise<void> {
    const stepErrors = Object.fromEntries(
      Object.entries(this.validate()).filter(([field]) => this.step.fields.includes(field)),
    );
    this.errors.set(stepErrors);
    if (Object.keys(stepErrors).length > 0) {
      return;
    }
    if (this.step.key === 'when' && !(await this.dateCoversDraft())) {
      return;
    }
    this.stepIndex.update((index) => index + 1);
    if (this.step.key === 'review' && this.idempotencyKey === null) {
      this.idempotencyKey = crypto.randomUUID();
    }
  }

  back(): void {
    this.errors.set({});
    this.submitError.set(null);
    this.showProblems.set(false);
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
      await this.next();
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
    } catch (error) {
      if (error instanceof NotEnoughAvailableError) {
        await this.availability.refresh();
        this.showProblems.set(true);
        this.submitError.set(
          'Something in your booking is no longer available for this date. Change the date or your items, then try again.',
        );
      } else if (error instanceof DeliveryZoneUnavailableError) {
        await this.askForAnotherZone();
      } else {
        this.submitError.set('Something went wrong submitting your booking. Please try again.');
      }
    } finally {
      this.submitting.set(false);
    }
  }

  private async loadZones(): Promise<void> {
    try {
      this.zones.set(await this.deliveryZoneService.getAll());
      this.zonesLoadError.set(false);
    } catch {
      this.zonesLoadError.set(true);
    }
  }

  // Goes back to the first step with the zones as they are now, once the
  // chosen one can no longer be booked.
  private async askForAnotherZone(): Promise<void> {
    await this.loadZones();
    this.draft.deliveryZone.set(null);
    this.stepIndex.set(0);
    this.errors.set({ deliveryZoneId: 'The delivery zone you chose is no longer available. Please choose another.' });
  }

  // Reads availability for the chosen date; false, with the reason shown,
  // when the database refuses the date or it cannot cover every item.
  private async dateCoversDraft(): Promise<boolean> {
    if (await this.availability.confirm()) {
      this.showProblems.set(false);
      return true;
    }
    if (this.availability.status() === 'out-of-range') {
      this.errors.set({ eventDate: 'Choose an event date from today up to two years ahead.' });
      this.editingDate.set(true);
    }
    this.showProblems.set(true);
    return false;
  }

  private validate(): FormErrors {
    return validateBookingForm({
      ...this.contact,
      eventDate: this.draft.eventDate(),
      deliveryZoneId: this.draft.deliveryZone()?.id ?? '',
    });
  }
}
