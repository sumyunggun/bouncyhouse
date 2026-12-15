import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { AuthService, Role } from '../core/auth.service';
import { routes } from '../app.routes';

describe('lazy-loaded admin routes', () => {
  async function navigateAs(roles: Role[], url: string): Promise<string> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        {
          provide: AuthService,
          useValue: {
            getCurrentRoles: () => roles,
            hasRole: (role: Role) => roles.includes(role),
          },
        },
      ],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    return TestBed.inject(Router).url;
  }

  it('opens the admin Home at /admin for any staff Role', async () => {
    expect(await navigateAs(['accounting'], '/admin')).toBe('/admin');
  });

  it('opens a section the Role can access', async () => {
    expect(await navigateAs(['admin'], '/admin/staff')).toBe('/admin/staff');
  });

  it('redirects an out-of-role section URL to the admin Home', async () => {
    expect(await navigateAs(['content_writer'], '/admin/staff')).toBe('/admin');
  });

  it('keeps a Staff Account with no Role out of /admin', async () => {
    expect(await navigateAs([], '/admin/bookings')).toBe('/');
  });
});
