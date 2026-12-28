import '@angular/compiler';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import { createBrowserClient, type BrowserClient } from '../src/app/core/supabase.service';
import packageJson from '../package.json';
import supabaseJs from '../node_modules/@supabase/supabase-js/package.json';

// The app builds its own Supabase client to keep Realtime out of the
// bundle. This drives that client and supabase-js's createClient through
// the same steps in a stand-in browser and compares every request and
// everything stored, so an upgrade that changes supabase-js's wiring fails.

const NOW = Math.floor(Date.now() / 1000);
const STORAGE_KEY = 'sb-parity-auth-token';
const user = { id: 'staff-1', email: 'staff@example.com', aud: 'authenticated' };
const session = (token: string, expiresAt = NOW + 3600) => ({
  access_token: token,
  refresh_token: `refresh-${token}`,
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: expiresAt,
  user,
});

type Connect = (url: string, key: string) => BrowserClient;
type Step = (client: BrowserClient) => PromiseLike<unknown>;
interface Start {
  key?: string;
  hash?: string;
  stored?: object;
}

const useEveryService: Step = async (client) => {
  await client.from('catalog_items').select('id, name').eq('is_active', true);
  await client.from('bookings').insert({ note: 'hello' });
  await client.rpc('held_roles');
  await client.rpc('item_availability', { p_date: '2027-01-01' });
  await client.storage.from('landing-images').upload('hero/a.png', new Blob(['x'], { type: 'image/png' }));
  await client.storage.from('landing-images').remove(['hero/a.png']);
};
const signIn: Step = (client) => client.auth.signInWithPassword({ email: user.email, password: 'secret' });

const saved = new Map<string, PropertyDescriptor | undefined>();
function setGlobal(name: string, value: unknown) {
  if (!saved.has(name)) saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

async function record(connect: Connect, start: Start, steps: Step[]) {
  const key = start.key ?? 'anon-key';
  const log: unknown[] = [];
  const store = new Map<string, string>();
  if (start.stored) store.set(STORAGE_KEY, JSON.stringify(start.stored));
  setGlobal('localStorage', {
    getItem: (name: string) => store.get(name) ?? null,
    setItem: (name: string, value: string) => void store.set(name, value),
    removeItem: (name: string) => void store.delete(name),
  });
  const location = { href: `https://app.example/${start.hash ?? ''}`, hash: start.hash ?? '' };
  setGlobal('window', Object.assign(new EventTarget(), { location }));
  setGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input);
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    // The rest of this header names the runtime, which is Bun here.
    headers['x-client-info'] = headers['x-client-info']?.split(';')[0];
    const body = init.body instanceof FormData ? [...init.body.keys()] : init.body;
    log.push({ url: url.href, method: init.method, headers, body });
    if (url.pathname === '/auth/v1/token') {
      return Response.json(session(`${url.searchParams.get('grant_type')}-token`));
    }
    if (url.pathname === '/auth/v1/user') return Response.json(user);
    return Response.json([]);
  });

  const client = connect('https://parity.supabase.co', key);
  const events: unknown[] = [];
  client.auth.onAuthStateChange((event, current) => void events.push([event, current?.access_token]));
  await client.auth.getSession();
  for (const step of steps) {
    await step(client);
    log.push({ stored: Object.fromEntries(store) });
  }
  await Bun.sleep(5);
  const publicUrl = client.storage.from('landing-images').getPublicUrl('hero/a.png').data.publicUrl;
  await client.auth.dispose();
  return { log, events, publicUrl, hash: location.hash };
}

const scenarios: Record<string, { start: Start; steps: Step[] }> = {
  'signed out': { start: {}, steps: [useEveryService] },
  'signed out with a publishable key': { start: { key: 'sb_publishable_x' }, steps: [useEveryService] },
  'sign-in, refresh and sign-out': {
    start: {},
    steps: [
      signIn,
      useEveryService,
      (client) => client.auth.refreshSession(),
      useEveryService,
      (client) => client.auth.signOut({ scope: 'local' }),
      useEveryService,
    ],
  },
  'stored session': { start: { stored: session('stored-token') }, steps: [useEveryService] },
  'expired stored session': { start: { stored: session('old-token', NOW - 60) }, steps: [useEveryService] },
  'recovery link': {
    start: {
      hash: `#access_token=link-token&refresh_token=r&expires_in=3600&expires_at=${NOW + 3600}&token_type=bearer&type=recovery`,
    },
    steps: [useEveryService],
  },
  'expired invite link': {
    start: { hash: '#error=access_denied&error_code=otp_expired&error_description=Expired' },
    steps: [useEveryService],
  },
};

describe('createBrowserClient matches supabase-js createClient', () => {
  beforeAll(() => {
    setGlobal('document', { visibilityState: 'visible' });
    setGlobal('BroadcastChannel', undefined);
  });

  afterAll(() => {
    for (const [name, original] of saved) {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    }
  });

  for (const [name, { start, steps }] of Object.entries(scenarios)) {
    test(name, async () => {
      const theirs = await record(createClient, start, steps);
      const ours = await record(createBrowserClient, start, steps);

      expect(theirs.log.length).toBeGreaterThan(5);
      expect(ours).toEqual(theirs);
    });
  }

  test('has the same auth settings', () => {
    const settings = (client: BrowserClient) => {
      const auth = client.auth as unknown as Record<string, unknown>;
      return {
        url: auth['url'],
        storageKey: auth['storageKey'],
        autoRefreshToken: auth['autoRefreshToken'],
        persistSession: auth['persistSession'],
        detectSessionInUrl: auth['detectSessionInUrl'],
        flowType: auth['flowType'],
        lock: auth['lock'],
        experimental: auth['experimental'],
        hasCustomAuthorizationHeader: auth['hasCustomAuthorizationHeader'],
        // createClient passes undefined where auth-js defaults to false.
        throwOnError: Boolean(auth['throwOnError']),
      };
    };
    const ours = createBrowserClient('https://parity.supabase.co', 'anon-key');
    const theirs = createClient('https://parity.supabase.co', 'anon-key');

    expect(settings(theirs).storageKey).toBe(STORAGE_KEY);
    expect(settings(ours)).toEqual(settings(theirs));
    void ours.auth.dispose();
    void theirs.auth.dispose();
  });

  test('uses the sub-package versions supabase-js itself depends on', () => {
    for (const name of ['@supabase/auth-js', '@supabase/postgrest-js', '@supabase/storage-js'] as const) {
      expect(packageJson.dependencies[name]).toBe(supabaseJs.dependencies[name]);
    }
  });
});
