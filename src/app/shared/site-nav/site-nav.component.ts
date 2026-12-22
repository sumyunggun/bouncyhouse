import { Component, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';

// Storefront header shown on every public page (docs/spec.md §3). Below the
// mobile breakpoint the links collapse behind a menu button; the list closes
// on navigation and on Escape. Request a Booking is hidden on mobile and shown
// beside the wordmark on desktop.
@Component({
  selector: 'app-site-nav',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './site-nav.component.html',
  styleUrl: './site-nav.component.css',
  host: { '(document:keydown.escape)': 'closeOnEscape()' },
})
export class SiteNavComponent {
  readonly menuOpen = signal(false);
  private readonly toggleButton = viewChild.required<ElementRef<HTMLButtonElement>>('toggleButton');

  constructor() {
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe(() => this.menuOpen.set(false));
  }

  toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  closeOnEscape(): void {
    if (!this.menuOpen()) return;
    this.menuOpen.set(false);
    this.toggleButton().nativeElement.focus();
  }
}
