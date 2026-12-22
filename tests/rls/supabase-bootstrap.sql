-- Minimal stand-in for what a hosted Supabase project provides before any
-- app migration runs, so the RLS tests exercise the same roles, grants and
-- auth.uid() a real project has. Applied as the superuser to an empty
-- database in a plain postgres:17 container.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
  END IF;
END
$$;

CREATE SCHEMA IF NOT EXISTS auth;

-- Hosted projects keep extensions in their own schema, with pgcrypto
-- installed there; migrations call its functions as extensions.<name>.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;

-- Same body as Supabase's auth.uid(): the JWT "sub" claim PostgREST puts in
-- request.jwt.claims, or NULL when there is none (anon).
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

-- Default privileges as observed on the hosted project for tables created
-- by the migrating role (postgres): the API roles get only TRUNCATE,
-- REFERENCES, TRIGGER and MAINTAIN (ACL "Dxtm"), no SELECT, INSERT, UPDATE
-- or DELETE. Migrations must grant table access explicitly.
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

-- Storage stand-in: the two tables of Supabase Storage's own `storage`
-- schema that the app's policies touch, with the columns those policies and
-- the tests use (a subset of the hosted ones), RLS enabled on both, and
-- the API roles granted every table privilege, as on the hosted project.
-- On a real project the Storage API runs each request's SQL under the
-- caller's role and JWT claims, exactly as `as()` in harness.ts does here,
-- so row-level security on storage.objects decides who may list, upload,
-- overwrite and delete. Not mimicked: the Storage API itself (it enforces
-- a bucket's file_size_limit and allowed_mime_types before writing, and
-- serves public buckets' objects without consulting RLS), storage's helper
-- functions, and its triggers.
CREATE SCHEMA IF NOT EXISTS storage;

CREATE TABLE storage.buckets (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  owner uuid,
  public boolean DEFAULT false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text REFERENCES storage.buckets (id),
  name text,
  owner uuid,
  metadata jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (bucket_id, name)
);

ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
GRANT ALL ON storage.buckets, storage.objects TO anon, authenticated, service_role;
