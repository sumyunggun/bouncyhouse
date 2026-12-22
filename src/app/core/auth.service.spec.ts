import { TestBed } from '@angular/core/testing';

import { AuthService, ROLE_REFRESH_MIN_INTERVAL_MS } from './auth.service';
import { SupabaseService } from './supabase.service';
import { FakeStaffAccount, FakeSupabase } from './testing/fake-supabase';

describe('AuthService', () => {
  const staff: FakeStaffAccount[] = [
    { id: 'u-admin', email: 'admin@example.com', password: 'right-pass', roles: ['admin'] },
    {
      id: 'u-multi',
      email: 'multi@example.com',
      password: 'right-pass',
      roles: ['content_writer', 'accounting'],
    },
    { id: 'u-none', email: 'none@example.com', password: 'right-pass', roles: [] },
  ];

  function create(supabase: FakeSupabase): AuthService {
    TestBed.configureTestingModule({ providers: [supabase.provider()] });
    return TestBed.inject(AuthService);
  }

  it('loads the Roles of an existing session on page load', async () => {
    const auth = create(new FakeSupabase(staff).signInAs('multi@example.com'));
    await auth.whenReady();
    expect(auth.signedIn()).toBe(true);
    expect([...auth.roles()]).toEqual(['content_writer', 'accounting']);
    expect(auth.hasRole('accounting')).toBe(true);
    expect(auth.hasRole('admin')).toBe(false);
  });

  describe('revoked Roles', () => {
    const revoked: FakeStaffAccount = {
      id: 'u-revoked',
      email: 'revoked@example.com',
      password: 'right-pass',
      roles: ['admin', 'accounting'],
      inactiveRoles: ['content_writer'],
    };

    async function rolesOf(supabase: FakeSupabase): Promise<string[]> {
      const auth = create(supabase.signInAs(revoked.email));
      await auth.whenReady();
      return [...auth.roles()];
    }

    it('leaves out an Admin’s own inactive assignment', async () => {
      expect(await rolesOf(new FakeSupabase([revoked]))).toEqual(['admin', 'accounting']);
    });

    it('leaves out a Role deactivated in the Roles list', async () => {
      const supabase = new FakeSupabase([revoked]);
      supabase.tables.roles.find((row) => row['key'] === 'accounting')!['is_active'] = false;
      expect(await rolesOf(supabase)).toEqual(['admin']);
    });

    it('holds nothing when the Staff Account is deactivated', async () => {
      const supabase = new FakeSupabase([revoked]).withRows('staff_accounts', [
        { id: revoked.id, is_active: false },
      ]);
      expect(await rolesOf(supabase)).toEqual([]);
    });
  });

  it('is signed out with no Roles when there is no session', async () => {
    const auth = create(new FakeSupabase(staff));
    await auth.whenReady();
    expect(auth.signedIn()).toBe(false);
    expect(auth.roles()).toEqual([]);
  });

  it('signs in with email and password and loads that Staff Account’s Roles', async () => {
    const auth = create(new FakeSupabase(staff));
    await auth.whenReady();
    expect(await auth.signIn('admin@example.com', 'right-pass')).toBe('ok');
    expect(auth.signedIn()).toBe(true);
    expect([...auth.roles()]).toEqual(['admin']);
  });

  it('gives the same result for a wrong password and an unknown email', async () => {
    const auth = create(new FakeSupabase(staff));
    expect(await auth.signIn('admin@example.com', 'wrong-pass')).toBe('invalid-credentials');
    expect(await auth.signIn('nobody@example.com', 'right-pass')).toBe('invalid-credentials');
    expect(auth.signedIn()).toBe(false);
    expect(auth.roles()).toEqual([]);
  });

  for (const failure of ['network', 'rate-limit'] as const) {
    it(`reports sign-in as unavailable on a ${failure} failure`, async () => {
      const supabase = new FakeSupabase(staff);
      supabase.signInFailure = failure;
      const auth = create(supabase);
      expect(await auth.signIn('admin@example.com', 'right-pass')).toBe('unavailable');
      expect(auth.signedIn()).toBe(false);
    });
  }

  it('signs in a user with no staff Role, holding no Roles', async () => {
    const auth = create(new FakeSupabase(staff));
    expect(await auth.signIn('none@example.com', 'right-pass')).toBe('ok');
    expect(auth.signedIn()).toBe(true);
    expect(auth.roles()).toEqual([]);
  });

  it('signs out and reports unavailable when Roles cannot be loaded after sign-in', async () => {
    const supabase = new FakeSupabase(staff);
    supabase.rolesQueryFails = true;
    const auth = create(supabase);
    expect(await auth.signIn('admin@example.com', 'right-pass')).toBe('unavailable');
    expect(auth.signedIn()).toBe(false);
    expect(supabase.session).toBeNull();
  });

  it('signing out clears the session and the Roles', async () => {
    const supabase = new FakeSupabase(staff).signInAs('admin@example.com');
    const auth = create(supabase);
    await auth.whenReady();
    await auth.signOut();
    expect(auth.signedIn()).toBe(false);
    expect(auth.roles()).toEqual([]);
    expect(supabase.session).toBeNull();
  });

  it('treats an existing session as signed out when its Roles cannot be loaded', async () => {
    const supabase = new FakeSupabase(staff).signInAs('admin@example.com');
    supabase.rolesQueryFails = true;
    const auth = create(supabase);
    await auth.whenReady();
    expect(auth.signedIn()).toBe(false);
    expect(auth.roles()).toEqual([]);
  });

  it('is signed out, and sign-in is unavailable, when Supabase is not configured', async () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SupabaseService,
          useValue: {
            get client(): never {
              throw new Error('Supabase client is not configured');
            },
          },
        },
      ],
    });
    const auth = TestBed.inject(AuthService);
    await auth.whenReady();
    expect(auth.signedIn()).toBe(false);
    expect(await auth.signIn('admin@example.com', 'right-pass')).toBe('unavailable');
  });

  it('removes the stored session on sign-out even when the revoke request fails', async () => {
    const supabase = new FakeSupabase(staff).signInAs('admin@example.com');
    supabase.signOutRequestFails = true;
    const auth = create(supabase);
    await auth.whenReady();
    await auth.signOut();
    expect(auth.signedIn()).toBe(false);
    expect(supabase.session).toBeNull();
  });

  it('queries the Roles once per sign-in, not again for its own SIGNED_IN event', async () => {
    const supabase = new FakeSupabase(staff);
    const auth = create(supabase);
    await auth.whenReady();
    await auth.signIn('admin@example.com', 'right-pass');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(supabase.rolesQueryCount).toBe(1);
  });

  it('switches to the other account’s Roles when another tab signs in as someone else', async () => {
    const supabase = new FakeSupabase(staff).signInAs('admin@example.com');
    const auth = create(supabase);
    await auth.whenReady();
    supabase.signInElsewhere('multi@example.com');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect([...auth.roles()]).toEqual(['content_writer', 'accounting']);
  });

  it('clears the Roles when Supabase reports the session ended after a fresh sign-in', async () => {
    const supabase = new FakeSupabase(staff);
    const auth = create(supabase);
    await auth.signIn('admin@example.com', 'right-pass');
    supabase.expireSession();
    expect(auth.signedIn()).toBe(false);
  });

  it('clears the Roles when Supabase reports the session ended', async () => {
    const supabase = new FakeSupabase(staff).signInAs('admin@example.com');
    const auth = create(supabase);
    await auth.whenReady();
    supabase.expireSession();
    expect(auth.signedIn()).toBe(false);
    expect(auth.roles()).toEqual([]);
  });

  describe('refreshRoles', () => {
    const account = (): FakeStaffAccount => ({
      id: 'u-refresh',
      email: 'refresh@example.com',
      password: 'right-pass',
      roles: ['admin', 'accounting'],
    });

    function open(accounts: FakeStaffAccount[], minGapMs = 0) {
      const supabase = new FakeSupabase(accounts).signInAs(accounts[0].email);
      TestBed.configureTestingModule({
        providers: [supabase.provider(), { provide: ROLE_REFRESH_MIN_INTERVAL_MS, useValue: minGapMs }],
      });
      return { supabase, auth: TestBed.inject(AuthService) };
    }

    it('drops a Role revoked since sign-in', async () => {
      const [acct] = [account()];
      const { auth } = open([acct]);
      await auth.whenReady();
      acct.roles = ['accounting'];
      await auth.refreshRoles();
      expect([...auth.roles()]).toEqual(['accounting']);
    });

    it('picks up a Role granted since sign-in', async () => {
      const [acct] = [account()];
      const { auth } = open([acct]);
      await auth.whenReady();
      acct.roles = ['admin', 'content_writer', 'accounting'];
      await auth.refreshRoles();
      expect([...auth.roles()]).toEqual(['admin', 'content_writer', 'accounting']);
    });

    it('keeps the Roles held when the read fails', async () => {
      const { auth, supabase } = open([account()]);
      await auth.whenReady();
      supabase.rolesQueryFails = true;
      await auth.refreshRoles();
      expect(auth.signedIn()).toBe(true);
      expect([...auth.roles()]).toEqual(['admin', 'accounting']);
    });

    it('leaves the Roles object untouched when nothing changed', async () => {
      const { auth } = open([account()]);
      await auth.whenReady();
      const before = auth.roles();
      await auth.refreshRoles();
      expect(auth.roles()).toBe(before);
    });

    it('shares one read between overlapping refreshes', async () => {
      const { auth, supabase } = open([account()]);
      await auth.whenReady();
      const before = supabase.rolesQueryCount;
      await Promise.all([auth.refreshRoles(), auth.refreshRoles(), auth.refreshRoles()]);
      expect(supabase.rolesQueryCount - before).toBe(1);
    });

    it('skips a read inside the throttle window and reads again after it', async () => {
      let now = 1_000_000;
      spyOn(Date, 'now').and.callFake(() => now);
      const { auth, supabase } = open([account()], 5000);
      await auth.whenReady();
      const before = supabase.rolesQueryCount;
      now += 1000;
      await auth.refreshRoles();
      expect(supabase.rolesQueryCount - before).toBe(0);
      now += 5000;
      await auth.refreshRoles();
      expect(supabase.rolesQueryCount - before).toBe(1);
    });

    it('does nothing for a signed-out visitor', async () => {
      TestBed.configureTestingModule({ providers: [new FakeSupabase().provider()] });
      const auth = TestBed.inject(AuthService);
      await auth.refreshRoles();
      expect(auth.signedIn()).toBe(false);
    });

    it('re-reads when the tab regains focus', async () => {
      const [acct] = [account()];
      const { auth } = open([acct]);
      await auth.whenReady();
      acct.roles = ['accounting'];
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect([...auth.roles()]).toEqual(['accounting']);
    });
  });
});
