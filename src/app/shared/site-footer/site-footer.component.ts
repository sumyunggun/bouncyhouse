import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

// Storefront footer shown on every public page: wordmark, tagline, links
// to the public pages and the delivery note.
@Component({
  selector: 'app-site-footer',
  imports: [RouterLink],
  templateUrl: './site-footer.component.html',
  styleUrl: './site-footer.component.css',
})
export class SiteFooterComponent {
  readonly year = new Date().getFullYear();
}
