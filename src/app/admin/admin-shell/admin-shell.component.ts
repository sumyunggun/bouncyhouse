import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { STAFF_SIGN_IN_PATH } from '../../core/staff-paths';
import { ADMIN_SECTIONS } from '../admin-sections';

// Shared admin shell (docs/spec.md §4, wayfinder #10 variant B): one
// shell/chrome for all Roles, with a nav filtered down to only the
// sections the signed-in Staff Account's Role(s) grant — unavailable
// sections are omitted from the DOM entirely, not shown disabled.
@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './admin-shell.component.html',
  styleUrl: './admin-shell.component.css',
})
export class AdminShellComponent {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  readonly visibleSections = computed(() =>
    ADMIN_SECTIONS.filter((section) =>
      section.roles.some((role) => this.authService.hasRole(role)),
    ),
  );

  async signOut(): Promise<void> {
    await this.authService.signOut();
    await this.router.navigateByUrl(STAFF_SIGN_IN_PATH);
  }
}
