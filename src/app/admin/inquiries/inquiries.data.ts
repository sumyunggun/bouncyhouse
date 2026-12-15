// Inquiry — db/schema/inquiries.ts. `status` here is a UI-only placeholder
// (the Inquiry schema doesn't define a status column yet) to show the
// workflow shape; not backed by a real field. Shared by the Inquiries
// section and the admin home summary.
export type InquiryStatus = 'new' | 'responded';

export interface InquiryRow {
  customerName: string;
  messageSnippet: string;
  receivedDate: string;
  status: InquiryStatus;
}

export const SAMPLE_INQUIRIES: readonly Readonly<InquiryRow>[] = [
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
