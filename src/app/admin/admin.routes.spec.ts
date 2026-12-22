import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { Role } from '../core/auth.service';
import { FakeSupabase } from '../core/testing/fake-supabase';
import { routes } from '../app.routes';

describe('lazy-loaded admin routes', () => {
  async function navigate(supabase: FakeSupabase, url: string): Promise<RouterTestingHarness> {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), supabase.provider()],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    return harness;
  }

  async function navigateAs(roles: Role[], url: string): Promise<string> {
    await navigate(FakeSupabase.signedInWith(roles), url);
    return TestBed.inject(Router).url;
  }

  it('opens the admin Home at /admin for any staff Role', async () => {
    expect(await navigateAs(['accounting'], '/admin')).toBe('/admin');
  });

  it('opens a section the Role can access', async () => {
    expect(await navigateAs(['admin'], '/admin/staff')).toBe('/admin/staff');
  });

  it('opens Bookings for Accounting, which reads them', async () => {
    expect(await navigateAs(['accounting'], '/admin/bookings')).toBe('/admin/bookings');
  });

  it('keeps Accounting out of Inquiries', async () => {
    expect(await navigateAs(['accounting'], '/admin/inquiries')).toBe('/admin');
  });

  it('redirects an out-of-role section URL to the admin Home', async () => {
    expect(await navigateAs(['content_writer'], '/admin/staff')).toBe('/admin');
  });

  it('opens the Events Log for an Admin', async () => {
    expect(await navigateAs(['admin'], '/admin/events-log')).toBe('/admin/events-log');
  });

  for (const roles of [['content_writer'], ['accounting'], ['content_writer', 'accounting']] as Role[][]) {
    it(`redirects ${roles.join(' + ')} from the Events Log to the admin Home`, async () => {
      expect(await navigateAs(roles, '/admin/events-log')).toBe('/admin');
    });
  }

  it('opens Promotions for an Admin', async () => {
    expect(await navigateAs(['admin'], '/admin/promotions')).toBe('/admin/promotions');
  });

  for (const roles of [['content_writer'], ['accounting'], ['content_writer', 'accounting']] as Role[][]) {
    it(`redirects ${roles.join(' + ')} from Promotions to the admin Home`, async () => {
      expect(await navigateAs(roles, '/admin/promotions')).toBe('/admin');
    });
  }

  it('keeps Content Writers out of Quotes', async () => {
    expect(await navigateAs(['content_writer'], '/admin/quotes')).toBe('/admin');
  });

  it('lets Accounting into Quotes', async () => {
    expect(await navigateAs(['accounting'], '/admin/quotes')).toBe('/admin/quotes');
  });

  for (const url of ['/admin', '/admin/bookings']) {
    it(`sends a signed-in user with no staff Role from ${url} to the no-access page`, async () => {
      expect(await navigateAs([], url)).toBe('/admin/no-access');
    });
  }

  it('sends a signed-out visitor opening an admin URL to the sign-in page', async () => {
    const harness = await navigate(new FakeSupabase(), '/admin/invoices');
    expect(TestBed.inject(Router).url).toBe('/admin/sign-in?returnUrl=%2Fadmin%2Finvoices');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Staff sign-in');
  });

  it('shows a signed-in user with no staff Role a plain no-access message', async () => {
    const harness = await navigate(FakeSupabase.signedInWith([]), '/admin');
    expect(harness.routeNativeElement?.textContent).toContain('No staff access');
  });
});
