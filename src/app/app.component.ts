import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { SiteNavComponent } from './shared/site-nav/site-nav.component';
import { WhatsappButtonComponent } from './shared/whatsapp-button/whatsapp-button.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, SiteNavComponent, WhatsappButtonComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent {
  title = 'bouncyhouse';

  // The site nav and the wa.me button are storefront elements (docs/spec.md
  // §3); /admin has its own shell, so both stay off it.
  private readonly router = inject(Router);
  readonly onStorefront = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => !event.urlAfterRedirects.startsWith('/admin')),
      startWith(!this.router.url.startsWith('/admin')),
    ),
    { initialValue: true },
  );
}
