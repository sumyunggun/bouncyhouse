import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService, SignInResult } from '../../core/auth.service';
import { safeAdminReturnUrl } from '../../core/staff-paths';

const SIGN_IN_ERRORS: Record<Exclude<SignInResult, 'ok'>, string> = {
  'invalid-credentials': 'Email or password is incorrect.',
  unavailable: 'Sign-in is unavailable right now. Try again in a few minutes.',
};

// Staff sign-in (email + password, Supabase Auth). Sits outside the
// Role-guarded admin shell; on success it returns to the admin URL the
// visitor originally asked for, if that URL is a safe admin path.
@Component({
  selector: 'app-sign-in',
  imports: [FormsModule],
  templateUrl: './sign-in.component.html',
  styleUrl: './sign-in.component.css',
})
export class SignInComponent {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  email = '';
  password = '';
  readonly error = signal<string | null>(null);
  readonly submitting = signal(false);

  async onSubmit(): Promise<void> {
    if (this.submitting()) {
      return;
    }
    const email = this.email.trim();
    if (!email || !this.password) {
      this.error.set('Enter your email and password.');
      return;
    }

    this.error.set(null);
    this.submitting.set(true);
    const result = await this.authService.signIn(email, this.password);
    this.submitting.set(false);

    if (result === 'ok') {
      const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
      await this.router.navigateByUrl(safeAdminReturnUrl(returnUrl));
      return;
    }
    this.password = '';
    this.error.set(SIGN_IN_ERRORS[result]);
  }
}
