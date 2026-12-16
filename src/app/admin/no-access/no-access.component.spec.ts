import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { NoAccessComponent } from './no-access.component';
import { AuthService } from '../../core/auth.service';
import { FakeSupabase } from '../../core/testing/fake-supabase';

describe('NoAccessComponent', () => {
  it('tells a signed-in user without a staff Role they have no access, and lets them sign out', async () => {
    const supabase = FakeSupabase.signedInWith([]);
    TestBed.configureTestingModule({
      imports: [NoAccessComponent],
      providers: [provideRouter([]), supabase.provider()],
    });
    await TestBed.inject(AuthService).whenReady();
    const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    const fixture = TestBed.createComponent(NoAccessComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    expect(root.querySelector('h1')?.textContent).toContain('No staff access');

    root.querySelector('button')?.click();
    await fixture.whenStable();

    expect(supabase.session).toBeNull();
    expect(navigate).toHaveBeenCalledWith('/admin/sign-in');
  });
});
