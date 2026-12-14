import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  BookingFormInput,
  FormErrors,
  validateBookingForm,
} from '../../core/booking-form-validation';
import { BookingService } from '../../core/booking.service';
import { DeliveryZoneService } from '../../core/delivery-zone.service';
import { DeliveryZone } from '../../core/delivery-zone.model';

// Single-step booking form — the stepper wizard from docs/spec.md §3 is
// deferred to a later phase (wayfinder #9). Captures the Booking row's own
// columns only; Unit/Bar Service item selection (booking_items) is part of
// the deferred Products-page cart work, not this form.
@Component({
  selector: 'app-book',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './book.component.html',
  styleUrl: './book.component.css',
})
export class BookComponent implements OnInit {
  private readonly deliveryZoneService = inject(DeliveryZoneService);
  private readonly bookingService = inject(BookingService);

  deliveryZones: DeliveryZone[] = [];
  zonesLoadError: string | null = null;

  form: BookingFormInput = {
    customerName: '',
    customerContact: '',
    eventDate: '',
    deliveryZoneId: '',
  };

  errors: FormErrors = {};
  submitError: string | null = null;
  submitted = false;

  ngOnInit(): void {
    this.deliveryZoneService
      .getAll()
      .then((zones) => {
        this.deliveryZones = zones;
      })
      .catch(() => {
        this.zonesLoadError = 'Could not load delivery zones right now — please try again shortly.';
      });
  }

  async onSubmit(): Promise<void> {
    this.submitError = null;
    this.errors = validateBookingForm(this.form);

    if (Object.keys(this.errors).length > 0) {
      return;
    }

    try {
      await this.bookingService.create(this.form);
      this.submitted = true;
    } catch {
      this.submitError = 'Something went wrong submitting your booking — please try again.';
    }
  }
}
