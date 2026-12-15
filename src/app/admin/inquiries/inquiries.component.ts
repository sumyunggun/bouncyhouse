import { Component } from '@angular/core';
import { SAMPLE_INQUIRIES } from './inquiries.data';

@Component({
  selector: 'app-admin-inquiries',
  imports: [],
  templateUrl: './inquiries.component.html',
  styleUrl: './inquiries.component.css',
})
export class InquiriesComponent {
  readonly inquiries = SAMPLE_INQUIRIES;
}
