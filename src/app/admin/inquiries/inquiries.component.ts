import { Component } from '@angular/core';

// Inquiry — db/schema/inquiries.ts. `status` here is a UI-only placeholder
// (the Inquiry schema doesn't define a status column yet) to show the
// workflow shape the task asked for; not backed by a real field.
interface InquiryRow {
  customerName: string;
  messageSnippet: string;
  receivedDate: string;
  status: string;
}

@Component({
  selector: 'app-admin-inquiries',
  imports: [],
  templateUrl: './inquiries.component.html',
  styleUrl: './inquiries.component.css',
})
export class InquiriesComponent {
  readonly inquiries: InquiryRow[] = [
    {
      customerName: 'Refilwe Sithole',
      messageSnippet: 'Looking for a quote for a 50-guest birthday in Rustenburg North...',
      receivedDate: '2026-12-10',
      status: 'new',
    },
    {
      customerName: 'Pieter van Zyl',
      messageSnippet: 'Do you deliver a Stretch Tent to Phokeng on a Sunday?',
      receivedDate: '2026-12-08',
      status: 'responded',
    },
    {
      customerName: 'Amogelang Khumalo',
      messageSnippet: 'Need Bar Service + Mobile Fridge for a corporate event...',
      receivedDate: '2026-12-05',
      status: 'new',
    },
  ];
}
