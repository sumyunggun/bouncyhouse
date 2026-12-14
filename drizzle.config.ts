import { defineConfig } from 'drizzle-kit';

const connectionString = process.env['SUPABASE_DB_URL'];

if (!connectionString) {
  throw new Error('SUPABASE_DB_URL is not set — see .env.example');
}

export default defineConfig({
  schema: './db/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: connectionString,
  },
  strict: true,
  verbose: true,
});
