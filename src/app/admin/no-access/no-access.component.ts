import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { STAFF_SIGN_IN_PATH } from '../../core/staff-paths';

// Where roleGuard sends a signed-in user whose Staff Account holds no
// staff Role: says so plainly and offers sign-out, so they can sign in
// with a different account.
@Component({
  selector: 'app-no-access',
  templateUrl: './no-access.component.html',
  styleUrl: './no-access.component.css',
})
export class NoAccessComponent {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  async signOut(): Promise<void> {
    try {
      await this.authService.signOut();
    } finally {
      await this.router.navigateByUrl(STAFF_SIGN_IN_PATH);
    }
  }
}
