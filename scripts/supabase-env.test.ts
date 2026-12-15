import { describe, expect, test } from 'bun:test';
import { validateSupabaseEnv } from './supabase-env';

function jwt(payload: object): string {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc(payload)}.signature`;
}

const url = 'https://abcdefghijklmnopqrst.supabase.co';
const anon = jwt({ role: 'anon', ref: 'abcdefghijklmnopqrst' });

describe('validateSupabaseEnv', () => {
  test('accepts the hosted API URL with an anon key', () => {
    expect(validateSupabaseEnv(url, anon, true)).toEqual([]);
  });

  test('accepts a publishable key', () => {
    expect(validateSupabaseEnv(url, 'sb_publishable_abc123', true)).toEqual([]);
  });

  test('accepts a local Supabase URL', () => {
    expect(validateSupabaseEnv('http://127.0.0.1:54321', anon, false)).toEqual([]);
  });

  test('allows empty values when not required (local dev, CI)', () => {
    expect(validateSupabaseEnv('', '', false)).toEqual([]);
  });

  test('rejects empty values when required (Netlify)', () => {
    expect(validateSupabaseEnv('', '', true)).toHaveLength(1);
  });

  test('rejects a postgres connection string without echoing it', () => {
    const secret = 'postgresql://postgres.ref:hunter2@aws-0-eu-west-1.pooler.supabase.com:6543/postgres';
    const errors = validateSupabaseEnv(secret, anon, true);
    expect(errors).toHaveLength(1);
    expect(errors.join(' ')).not.toContain('hunter2');
    expect(errors.join(' ')).toContain('SUPABASE_DB_URL');
  });

  test('rejects a plain http URL that is not local', () => {
    expect(validateSupabaseEnv('http://abcdefghijklmnopqrst.supabase.co', anon, true)).toHaveLength(1);
  });

  test('rejects a service_role key', () => {
    expect(validateSupabaseEnv(url, jwt({ role: 'service_role' }), true)).toHaveLength(1);
  });

  test('rejects a secret key', () => {
    expect(validateSupabaseEnv(url, 'sb_secret_abc123', true)).toHaveLength(1);
  });

  test('rejects a key that is not a JWT', () => {
    expect(validateSupabaseEnv(url, 'not-a-key', true)).toHaveLength(1);
  });
});
