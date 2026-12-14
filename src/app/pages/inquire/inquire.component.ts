import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  FormErrors,
  InquiryFormInput,
  validateInquiryForm,
} from '../../core/booking-form-validation';
import { InquiryService } from '../../core/inquiry.service';

// Standalone Inquiry form — no items required (docs/spec.md §3).
@Component({
  selector: 'app-inquire',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './inquire.component.html',
  styleUrl: './inquire.component.css',
})
export class InquireComponent {
  private readonly inquiryService = inject(InquiryService);

  form: InquiryFormInput = {
    customerName: '',
    customerContact: '',
    eventDate: '',
    guestCount: null,
    note: '',
  };

  errors: FormErrors = {};
  submitError: string | null = null;
  submitted = false;

  async onSubmit(): Promise<void> {
    this.submitError = null;
    this.errors = validateInquiryForm(this.form);

    if (Object.keys(this.errors).length > 0) {
      return;
    }

    try {
      await this.inquiryService.create(this.form);
      this.submitted = true;
    } catch {
      this.submitError = 'Something went wrong submitting your inquiry — please try again.';
    }
  }
}
