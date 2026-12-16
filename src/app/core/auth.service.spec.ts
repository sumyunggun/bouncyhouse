import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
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
});
