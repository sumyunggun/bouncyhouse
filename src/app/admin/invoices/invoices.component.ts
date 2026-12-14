import { Component } from '@angular/core';

// Invoice — db/schema/money.ts. status reuses the real invoiceStatus enum
// values (unpaid/paid/manual_refund_recorded) — see that schema's note on
// why the full state set is still blocked on wayfinder #4.
type InvoiceStatus = 'unpaid' | 'paid' | 'manual_refund_recorded';

interface InvoiceRow {
  customerName: string;
  amount: number;
  status: InvoiceStatus;
}

@Component({
  selector: 'app-admin-invoices',
  imports: [],
  templateUrl: './invoices.component.html',
  styleUrl: './invoices.component.css',
})
export class InvoicesComponent {
  readonly invoices: InvoiceRow[] = [
    { customerName: 'Naledi Mokoena', amount: 1200, status: 'paid' },
    { customerName: 'Johan Pretorius', amount: 1575, status: 'unpaid' },
    { customerName: 'Thandiwe Dlamini', amount: 900, status: 'manual_refund_recorded' },
  ];
}
