// Invoice — db/schema/money.ts. status reuses the real invoiceStatus enum
// values (unpaid/paid/manual_refund_recorded) — see that schema's note on
// why the full state set is still blocked on wayfinder #4. Shared by the
// Invoices section and the admin home KPIs.
export type InvoiceStatus = 'unpaid' | 'paid' | 'manual_refund_recorded';

export interface InvoiceRow {
  customerName: string;
  amount: number;
  status: InvoiceStatus;
}

export const SAMPLE_INVOICES: readonly Readonly<InvoiceRow>[] = [
  { customerName: 'Naledi Mokoena', amount: 1200, status: 'paid' },
  { customerName: 'Johan Pretorius', amount: 1575, status: 'unpaid' },
  { customerName: 'Thandiwe Dlamini', amount: 900, status: 'manual_refund_recorded' },
];
