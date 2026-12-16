import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { SignInComponent } from './sign-in.component';
import { AuthService } from '../../core/auth.service';
import { FakeSupabase } from '../../core/testing/fake-supabase';

describe('SignInComponent', () => {
  let supabase: FakeSupabase;
  let harness: RouterTestingHarness;
  let navigate: jasmine.Spy;

  async function open(url = '/admin/sign-in'): Promise<HTMLElement> {
    supabase = new FakeSupabase([
      { id: 'u-admin', email: 'admin@example.com', password: 'right-pass', roles: ['admin'] },
    ]);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'admin/sign-in', component: SignInComponent }]),
        supabase.provider(),
      ],
    });
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    return harness.routeNativeElement as HTMLElement;
  }

  async function submit(root: HTMLElement, email: string, password: string): Promise<void> {
    const emailInput = root.querySelector<HTMLInputElement>('input[type="email"]');
    const passwordInput = root.querySelector<HTMLInputElement>('input[type="password"]');
    if (!emailInput || !passwordInput) {
      throw new Error('sign-in form inputs not found');
    }
    emailInput.value = email;
    emailInput.dispatchEvent(new Event('input'));
    passwordInput.value = password;
    passwordInput.dispatchEvent(new Event('input'));
    root.querySelector('form')?.dispatchEvent(new Event('submit'));
    harness.detectChanges();
    for (let tick = 0; tick < 50 && root.querySelector('button[disabled]'); tick++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      harness.detectChanges();
    }
    await harness.fixture.whenStable();
  }

  function alertText(root: HTMLElement): string {
    return root.querySelector('[role="alert"]')?.textContent?.trim() ?? '';
  }

  it('shows the same plain error for a wrong password and for an unknown email', async () => {
    const root = await open();
    await submit(root, 'admin@example.com', 'wrong-pass');
    const wrongPassword = alertText(root);
    await submit(root, 'nobody@example.com', 'right-pass');
    expect(wrongPassword).toBe('Email or password is incorrect.');
    expect(alertText(root)).toBe(wrongPassword);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('says sign-in is unavailable when Supabase cannot be reached', async () => {
    const root = await open();
    supabase.signInFailure = 'network';
    await submit(root, 'admin@example.com', 'right-pass');
    expect(alertText(root)).toBe('Sign-in is unavailable right now. Try again in a few minutes.');
  });

  it('asks for both fields before contacting Supabase', async () => {
    const root = await open();
    await submit(root, '', '');
    expect(alertText(root)).toBe('Enter your email and password.');
    expect(supabase.session).toBeNull();
  });

  it('signs in and returns to the admin URL the visitor asked for', async () => {
    const root = await open('/admin/sign-in?returnUrl=%2Fadmin%2Fstaff');
    await submit(root, 'admin@example.com', 'right-pass');
    expect(TestBed.inject(AuthService).roles()).toEqual(['admin']);
    expect(navigate).toHaveBeenCalledWith('/admin/staff');
  });

  it('ignores a return URL that leaves the admin area', async () => {
    const root = await open('/admin/sign-in?returnUrl=%2F%2Fevil.example%2Fadmin');
    await submit(root, 'admin@example.com', 'right-pass');
    expect(navigate).toHaveBeenCalledWith('/admin');
  });
});
