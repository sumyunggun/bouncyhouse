import { defineConfig } from 'drizzle-kit';
import { getSupabaseDbUrl } from './db/env';

export default defineConfig({
  schema: './db/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: getSupabaseDbUrl(),
  },
  strict: true,
  verbose: true,
});
