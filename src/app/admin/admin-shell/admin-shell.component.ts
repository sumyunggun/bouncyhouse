import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { ADMIN_SECTIONS, AdminSection } from '../admin-sections';

// Shared admin shell (docs/spec.md §4, wayfinder #10 variant B): one
// shell/chrome for all Roles, with a nav filtered down to only the
// sections the current Staff Account's Role(s) grant — unavailable
// sections are omitted from the DOM entirely, not shown disabled. Backed
// by AuthService.hasRole (currently the getCurrentRoles() stub — see that
// file's TODO).
@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './admin-shell.component.html',
  styleUrl: './admin-shell.component.css',
})
export class AdminShellComponent {
  private readonly authService = inject(AuthService);

  get visibleSections(): AdminSection[] {
    return ADMIN_SECTIONS.filter((section) =>
      section.roles.some((role) => this.authService.hasRole(role)),
    );
  }
}
