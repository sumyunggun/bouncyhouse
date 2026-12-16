import { Component } from '@angular/core';
import { SAMPLE_INVOICES } from '../../core/invoices.data';

@Component({
  selector: 'app-admin-invoices',
  imports: [],
  templateUrl: './invoices.component.html',
  styleUrl: './invoices.component.css',
})
export class InvoicesComponent {
  readonly invoices = SAMPLE_INVOICES;
}
