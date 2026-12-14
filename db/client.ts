import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';
import { getSupabaseDbUrl } from './env';

const queryClient = postgres(getSupabaseDbUrl());

export const db = drizzle(queryClient, { schema });
