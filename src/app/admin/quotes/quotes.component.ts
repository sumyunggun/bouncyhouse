import { Component } from '@angular/core';
import { SAMPLE_QUOTES } from './quotes.data';

@Component({
  selector: 'app-admin-quotes',
  imports: [],
  templateUrl: './quotes.component.html',
  styleUrl: './quotes.component.css',
})
export class QuotesComponent {
  readonly quotes = SAMPLE_QUOTES;
}
