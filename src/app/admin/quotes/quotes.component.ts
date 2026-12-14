import { Component } from '@angular/core';

// Quote — db/schema/money.ts. status is plain text per that schema's note
// (spec §2 doesn't enumerate Quote states).
interface QuoteRow {
  customerName: string;
  amount: number;
  status: string;
}

@Component({
  selector: 'app-admin-quotes',
  imports: [],
  templateUrl: './quotes.component.html',
  styleUrl: './quotes.component.css',
})
export class QuotesComponent {
  readonly quotes: QuoteRow[] = [
    { customerName: 'Naledi Mokoena', amount: 2400, status: 'sent' },
    { customerName: 'Johan Pretorius', amount: 3150, status: 'draft' },
    { customerName: 'Amogelang Khumalo', amount: 5600, status: 'accepted' },
  ];
}
