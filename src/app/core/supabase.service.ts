import { Injectable } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../environments/environment';

export { isAuthApiError } from '@supabase/supabase-js';

// Browser-side Supabase client (anon key + RLS) — separate from the
// Drizzle setup in db/, which is migrations-only and server-side.
// environment.supabaseUrl/supabaseAnonKey are placeholders until
// scripts/write-env.ts fills them in from SUPABASE_URL/SUPABASE_ANON_KEY
// at build time (see .env.example) — never hardcode real values here.
@Injectable({
  providedIn: 'root',
})
export class SupabaseService {
  private readonly supabaseClient: SupabaseClient | null;

  constructor() {
    if (!environment.supabaseUrl || !environment.supabaseAnonKey) {
      console.warn(
        'SupabaseService: supabaseUrl/supabaseAnonKey are empty — Supabase calls will be unavailable. Set SUPABASE_URL/SUPABASE_ANON_KEY before building.',
      );
      this.supabaseClient = null;
      return;
    }

    this.supabaseClient = createClient(environment.supabaseUrl, environment.supabaseAnonKey);
  }

  get client(): SupabaseClient {
    if (!this.supabaseClient) {
      throw new Error(
        'Supabase client is not configured — SUPABASE_URL/SUPABASE_ANON_KEY were not set at build time.',
      );
    }

    return this.supabaseClient;
  }
}
