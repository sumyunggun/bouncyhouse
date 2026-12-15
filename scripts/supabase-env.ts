// Validates the Supabase values that get compiled into the public browser
// bundle. Anything written here is readable by every visitor, so the only
// acceptable values are the project's https API URL and its public anon key.
// Error messages never include the rejected value: it may be a secret.

const hostedUrl = /^https:\/\/[a-z0-9]+\.supabase\.co\/?$/;
const localUrl = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/;

function jwtRole(token: string): string | undefined {
  const parts = token.split('.');
  if (parts.length !== 3) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { role?: unknown };
    return typeof payload.role === 'string' ? payload.role : undefined;
  } catch {
    return undefined;
  }
}

export function validateSupabaseEnv(url: string, anonKey: string, required: boolean): string[] {
  const errors: string[] = [];

  if (!url || !anonKey) {
    if (required) {
      errors.push(
        'SUPABASE_URL and SUPABASE_ANON_KEY must both be set for this build. Set them in the Netlify site environment variables (Project Settings > API in Supabase).',
      );
    }
    return errors;
  }

  if (!hostedUrl.test(url) && !localUrl.test(url)) {
    errors.push(
      'SUPABASE_URL must be the project API URL, https://<project-ref>.supabase.co (Supabase: Project Settings > API > Project URL). A postgresql:// connection string belongs in SUPABASE_DB_URL, which must never be set for a browser build.',
    );
  }

  const isPublishable = anonKey.startsWith('sb_publishable_');
  const role = jwtRole(anonKey);
  if (!isPublishable && role !== 'anon') {
    errors.push(
      'SUPABASE_ANON_KEY must be the public anon (or sb_publishable_) key from Supabase Project Settings > API. A service_role or secret key would give every visitor full database access.',
    );
  }

  return errors;
}
