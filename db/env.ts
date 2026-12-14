// Shared env lookup for db/client.ts and drizzle.config.ts — single place
// to change if the connection-string source or its error message changes.
export function getSupabaseDbUrl(): string {
  const connectionString = process.env['SUPABASE_DB_URL'];

  if (!connectionString) {
    throw new Error('SUPABASE_DB_URL is not set — see .env.example');
  }

  return connectionString;
}
