import { computed, inject, Injectable, signal } from '@angular/core';
import { isAuthApiError } from '@supabase/supabase-js';
import { SupabaseService } from './supabase.service';

// Role — one of the three permission sets a Staff Account can hold
// (see GLOSSARY.md "Role"). Mirrors db/schema/staff.ts's `role` pgEnum.
// ALL_ROLES is the single source of truth for the full set — derive from
// it (e.g. in role.guard.ts) instead of re-listing roles elsewhere.
export const ALL_ROLES = ['admin', 'content_writer', 'accounting'] as const;
export type Role = (typeof ALL_ROLES)[number];

// 'invalid-credentials' covers a wrong password and an unknown email alike,
// so the sign-in page cannot reveal which accounts exist.
export type SignInResult = 'ok' | 'invalid-credentials' | 'unavailable';

type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'signed-in'; userId: string; roles: readonly Role[] };

// The signed-in Staff Account and its Roles, read from Supabase Auth and
// the user's own rows of the `staff_roles` table (filtered by their user
// id; RLS lets an Admin read other Staff Accounts' rows too). Roles are
// taken exactly as returned. This is the one place the current Roles live; guards, the admin nav and
// the admin home all read them from here.
@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly supabase = inject(SupabaseService);
  private readonly state = signal<AuthState>({ status: 'loading' });
  private restored: Promise<void> | null = null;
  private loadingRolesFor: string | null = null;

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
      this.state.set({ status: 'signed-in', userId, roles: await this.loadRoles(userId) });
    } finally {
      this.loadingRolesFor = null;
    }
  }

  private async loadRoles(userId: string): Promise<Role[]> {
    const { data, error } = await this.supabase.client
      .from('staff_roles')
      .select('role')
      .eq('staff_account_id', userId);
    if (error) {
      throw new Error(`Could not load staff Roles: ${error.message}`);
    }
    const held = new Set((data ?? []).map((row: { role: string }) => row.role));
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
