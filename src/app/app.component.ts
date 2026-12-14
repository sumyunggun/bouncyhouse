import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { WhatsappButtonComponent } from './shared/whatsapp-button/whatsapp-button.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, WhatsappButtonComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent {
  title = 'bouncyhouse';

  // The wa.me button is a storefront element (docs/spec.md §3); it's kept
  // off /admin rather than touching the (out-of-scope this phase) admin
  // shell to hide it itself.
  private readonly router = inject(Router);
  readonly showWhatsappButton = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => !event.urlAfterRedirects.startsWith('/admin')),
      startWith(!this.router.url.startsWith('/admin')),
    ),
    { initialValue: true },
  );
}
