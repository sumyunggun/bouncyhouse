import { Injectable } from '@angular/core';
import { AuthClient } from '@supabase/auth-js';
import { PostgrestClient } from '@supabase/postgrest-js';
import { StorageClient } from '@supabase/storage-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../environments/environment';

export { isAuthApiError } from '@supabase/auth-js';

// The parts of supabase-js the app uses. Realtime and Edge Function calls
// are left out so their code stays out of the initial bundle.
export type BrowserClient = Pick<SupabaseClient, 'auth' | 'from' | 'rpc' | 'storage'>;

// Builds what supabase-js's createClient(url, anonKey) builds, minus
// Realtime and Edge Functions, from the same sub-packages: same endpoints,
// auth defaults, session storage key and request headers.
// scripts/supabase-client-parity.test.ts compares the two request by request.
export function createBrowserClient(supabaseUrl: string, anonKey: string): BrowserClient {
  const baseUrl = new URL(supabaseUrl.endsWith('/') ? supabaseUrl : `${supabaseUrl}/`);
  const headers = { 'X-Client-Info': 'supabase-js/2.120.0; platform=browser' };

  const auth = new AuthClient({
    url: new URL('auth/v1', baseUrl).href,
    headers: { Authorization: `Bearer ${anonKey}`, apikey: anonKey, ...headers },
    storageKey: `sb-${baseUrl.hostname.split('.')[0]}-auth-token`,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
    flowType: 'implicit',
  });

  const send: typeof fetch = (input, init) => fetch(input, init);

  // Reads the session on every request, so a refreshed token or a sign-out
  // applies from the next request on. getSession refreshes an expired token.
  const withAuth =
    (request: typeof fetch): typeof fetch =>
    async (input, init) => {
      const { data } = await auth.getSession();
      const requestHeaders = new Headers(init?.headers);
      if (!requestHeaders.has('apikey')) {
        requestHeaders.set('apikey', anonKey);
      }
      if (!requestHeaders.has('Authorization')) {
        requestHeaders.set('Authorization', `Bearer ${data.session?.access_token ?? anonKey}`);
      }
      return request(input, { ...init, headers: requestHeaders });
    };

  const rest = new PostgrestClient(new URL('rest/v1', baseUrl).href, {
    headers,
    schema: 'public',
    fetch: send,
    wrapFetch: withAuth,
  });

  return {
    auth,
    from: rest.from.bind(rest),
    rpc: rest.rpc.bind(rest),
    storage: new StorageClient(new URL('storage/v1', baseUrl).href, headers, withAuth(send)),
  };
}

// Browser-side Supabase client (anon key + RLS) — separate from the
// Drizzle setup in db/, which is migrations-only and server-side.
// environment.supabaseUrl/supabaseAnonKey are placeholders until
// scripts/write-env.ts fills them in from SUPABASE_URL/SUPABASE_ANON_KEY
// at build time (see .env.example) — never hardcode real values here.
@Injectable({
  providedIn: 'root',
})
export class SupabaseService {
  private readonly supabaseClient: BrowserClient | null;

  constructor() {
    if (!environment.supabaseUrl || !environment.supabaseAnonKey) {
      console.warn(
        'SupabaseService: supabaseUrl/supabaseAnonKey are empty — Supabase calls will be unavailable. Set SUPABASE_URL/SUPABASE_ANON_KEY before building.',
      );
      this.supabaseClient = null;
      return;
    }

    this.supabaseClient = createBrowserClient(environment.supabaseUrl, environment.supabaseAnonKey);
  }

  get client(): BrowserClient {
    if (!this.supabaseClient) {
      throw new Error(
        'Supabase client is not configured — SUPABASE_URL/SUPABASE_ANON_KEY were not set at build time.',
      );
    }

    return this.supabaseClient;
  }
}
