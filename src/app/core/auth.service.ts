import { computed, inject, Injectable, InjectionToken, signal } from '@angular/core';
import { SupabaseService, isAuthApiError } from './supabase.service';

// Role — one of the three permission sets a Staff Account can hold
// (see GLOSSARY.md "Role"). Mirrors db/schema/staff.ts's `role` pgEnum.
// ALL_ROLES is the single source of truth for the full set — derive from
// it (e.g. in role.guard.ts) instead of re-listing roles elsewhere.
export const ALL_ROLES = ['admin', 'content_writer', 'accounting'] as const;
export type Role = (typeof ALL_ROLES)[number];

// 'invalid-credentials' covers a wrong password and an unknown email alike,
// so the sign-in page cannot reveal which accounts exist.
export type SignInResult = 'ok' | 'invalid-credentials' | 'unavailable';

// Shortest gap between two reads of the held Roles that a navigation or a
// returning tab may cause, so quick clicking costs one read.
export const ROLE_REFRESH_MIN_INTERVAL_MS = new InjectionToken<number>('ROLE_REFRESH_MIN_INTERVAL_MS', {
  factory: () => 5000,
});

type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'signed-in'; userId: string; roles: readonly Role[] };

// The signed-in Staff Account and its Roles, read from Supabase Auth and
// the database's held_roles() function (drizzle/0011), which leaves out
// inactive assignments, deactivated Roles and deactivated Staff Accounts.
// This is the one place the current Roles live; guards, the admin nav and
// the admin home all read them from here.
@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly supabase = inject(SupabaseService);
  private readonly state = signal<AuthState>({ status: 'loading' });
  private restored: Promise<void> | null = null;
  private loadingRolesFor: string | null = null;
  private readonly minRefreshGap = inject(ROLE_REFRESH_MIN_INTERVAL_MS);
  private lastRolesReadAt = 0;
  private refreshing: Promise<void> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      const onReturn = () => {
        if (document.visibilityState !== 'hidden') {
          void this.refreshRoles();
        }
      };
      window.addEventListener('focus', onReturn);
      document.addEventListener('visibilitychange', onReturn);
    }
  }

  readonly signedIn = computed(() => this.state().status === 'signed-in');
  readonly roles = computed<readonly Role[]>(() => {
    const state = this.state();
    return state.status === 'signed-in' ? state.roles : [];
  });

  // Resolves once any existing session (and its Roles) has been loaded,
  // so guards never decide on the initial, not-yet-loaded state.
  whenReady(): Promise<void> {
    this.restored ??= this.restoreSession();
    return this.restored;
  }

  async signIn(email: string, password: string): Promise<SignInResult> {
    await this.whenReady();
    let userId: string;
    try {
      const { data, error } = await this.supabase.client.auth.signInWithPassword({
        email,
        password,
      });
      if (error || !data.user) {
        return isRejectedCredentials(error) ? 'invalid-credentials' : 'unavailable';
      }
      userId = data.user.id;
    } catch {
      return 'unavailable';
    }
    try {
      await this.adopt(userId);
      return 'ok';
    } catch {
      await this.signOut();
      return 'unavailable';
    }
  }

  async signOut(): Promise<void> {
    await this.whenReady();
    try {
      await this.supabase.client.auth.signOut({ scope: 'local' });
    } finally {
      this.state.set({ status: 'signed-out' });
    }
  }

  // Re-reads the held Roles of the signed-in Staff Account so a Role
  // revoked or granted since sign-in shows without a reload. At most one
  // read runs at a time and none starts within the throttle window of the
  // last; a failed read keeps the Roles already held. Unchanged Roles leave
  // the state alone, so nothing re-renders.
  async refreshRoles(): Promise<void> {
    await this.whenReady();
    const state = this.state();
    if (state.status !== 'signed-in') {
      return;
    }
    if (this.refreshing) {
      return this.refreshing;
    }
    if (Date.now() - this.lastRolesReadAt < this.minRefreshGap) {
      return;
    }
    this.refreshing = this.reloadRoles(state.userId).finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  private async reloadRoles(userId: string): Promise<void> {
    this.lastRolesReadAt = Date.now();
    try {
      const roles = await this.loadRoles();
      const current = this.state();
      if (
        current.status === 'signed-in' &&
        current.userId === userId &&
        (roles.length !== current.roles.length || roles.some((role, i) => role !== current.roles[i]))
      ) {
        this.state.set({ status: 'signed-in', userId, roles });
      }
    } catch {
      // Keep the Roles already held.
    }
  }

  hasRole(role: Role): boolean {
    return this.roles().includes(role);
  }

  private async restoreSession(): Promise<void> {
    try {
      const client = this.supabase.client;
      client.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') {
          this.state.set({ status: 'signed-out' });
        } else if (event === 'SIGNED_IN' && session) {
          // Supabase calls listeners while it holds its auth lock, so the
          // Roles query must run after this callback returns.
          setTimeout(() => void this.adoptIfNew(session.user.id));
        }
      });
      const { data } = await client.auth.getSession();
      if (data.session) {
        await this.adopt(data.session.user.id);
      } else {
        this.state.set({ status: 'signed-out' });
      }
    } catch {
      this.state.set({ status: 'signed-out' });
    }
  }

  // A sign-in in another tab switches this tab to that account and its Roles.
  private async adoptIfNew(userId: string): Promise<void> {
    const state = this.state();
    if (this.loadingRolesFor === userId || (state.status === 'signed-in' && state.userId === userId)) {
      return;
    }
    try {
      await this.adopt(userId);
    } catch {
      this.state.set({ status: 'signed-out' });
    }
  }

  private async adopt(userId: string): Promise<void> {
    this.loadingRolesFor = userId;
    try {
      const roles = await this.loadRoles();
      this.lastRolesReadAt = Date.now();
      this.state.set({ status: 'signed-in', userId, roles });
    } finally {
      this.loadingRolesFor = null;
    }
  }

  private async loadRoles(): Promise<Role[]> {
    const { data, error } = await this.supabase.client.rpc('held_roles');
    if (error) {
      throw new Error(`Could not load staff Roles: ${error.message}`);
    }
    const held = new Set<string>(data ?? []);
    return ALL_ROLES.filter((role) => held.has(role));
  }
}

// Supabase Auth answers a bad email/password pair with a 4xx AuthApiError
// (invalid_credentials, or email_not_confirmed for an unconfirmed account);
// rate limiting (429), server errors and network failures are not the
// user's credentials and are reported as unavailable instead.
function isRejectedCredentials(error: unknown): boolean {
  return isAuthApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 429;
}
