import { BrowserClient, createBrowserClient } from './supabase.service';

// Runs the real client in the browser against a stubbed network, so these
// prove what each request carries and what the browser keeps.
const ANON_KEY = 'anon-key';

interface SentRequest {
  method: string;
  path: string;
  headers: Headers;
}

const user = { id: 'staff-1', email: 'staff@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: {} };

function sessionWith(accessToken: string, expiresIn = 3600) {
  return {
    access_token: accessToken,
    refresh_token: `refresh-${accessToken}`,
    token_type: 'bearer',
    expires_in: expiresIn,
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    user,
  };
}

describe('createBrowserClient', () => {
  let projects = 0;
  let project: string;
  let sent: SentRequest[];
  let clients: BrowserClient[];

  // Each test gets its own project, and so its own storage key.
  const storageKey = () => `sb-${project}-auth-token`;
  const storedToken = () => JSON.parse(localStorage.getItem(storageKey()) ?? 'null')?.access_token;

  function connect(): BrowserClient {
    const client = createBrowserClient(`https://${project}.supabase.co`, ANON_KEY);
    clients.push(client);
    return client;
  }

  function lastTo(path: string): SentRequest {
    const match = sent.filter((request) => request.path === path).at(-1);
    if (!match) {
      throw new Error(`No request to ${path}; saw ${sent.map((request) => request.path).join(', ')}`);
    }
    return match;
  }

  async function tokenOnNextRead(client: BrowserClient): Promise<string | null> {
    await client.from('catalog_items').select();
    return lastTo('/rest/v1/catalog_items').headers.get('Authorization');
  }

  beforeEach(() => {
    project = `clienttest${++projects}`;
    sent = [];
    clients = [];
    spyOn(window, 'fetch').and.callFake(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      sent.push({ method: init?.method ?? 'GET', path: url.pathname, headers: new Headers(init?.headers) });
      if (url.pathname === '/auth/v1/token') {
        const grant = url.searchParams.get('grant_type');
        return Response.json(sessionWith(grant === 'password' ? 'signed-in-token' : 'refreshed-token'));
      }
      if (url.pathname === '/auth/v1/user') {
        return Response.json(user);
      }
      return url.pathname === '/auth/v1/logout' ? new Response(null, { status: 204 }) : Response.json([]);
    });
  });

  afterEach(async () => {
    await Promise.all(clients.map((client) => client.auth.dispose()));
    localStorage.removeItem(storageKey());
  });

  it('sends the anon key on table, function and storage requests when signed out', async () => {
    const client = connect();
    await client.from('catalog_items').select();
    await client.rpc('held_roles');
    await client.storage.from('landing-images').list();

    for (const path of [
      '/rest/v1/catalog_items',
      '/rest/v1/rpc/held_roles',
      '/storage/v1/object/list/landing-images',
    ]) {
      expect(lastTo(path).headers.get('apikey')).withContext(path).toBe(ANON_KEY);
      expect(lastTo(path).headers.get('Authorization')).withContext(path).toBe(`Bearer ${ANON_KEY}`);
    }
  });

  it('sends the signed-in user token, with the anon key as apikey, on every service', async () => {
    const client = connect();
    const { error } = await client.auth.signInWithPassword({ email: user.email, password: 'secret' });
    expect(error).toBeNull();
    expect(lastTo('/auth/v1/token').headers.get('apikey')).toBe(ANON_KEY);

    await client.from('catalog_items').insert({ name: 'Castle' });
    await client.rpc('held_roles');
    await client.storage.from('landing-images').remove(['hero/a.png']);

    for (const path of ['/rest/v1/catalog_items', '/rest/v1/rpc/held_roles', '/storage/v1/object/landing-images']) {
      expect(lastTo(path).headers.get('apikey')).withContext(path).toBe(ANON_KEY);
      expect(lastTo(path).headers.get('Authorization')).withContext(path).toBe('Bearer signed-in-token');
    }
  });

  it('uses the new token on the next request after a refresh', async () => {
    const client = connect();
    await client.auth.signInWithPassword({ email: user.email, password: 'secret' });
    expect(await tokenOnNextRead(client)).toBe('Bearer signed-in-token');

    await client.auth.refreshSession();

    expect(await tokenOnNextRead(client)).toBe('Bearer refreshed-token');
    expect(storedToken()).toBe('refreshed-token');
  });

  it('refreshes an expired stored session before sending the request', async () => {
    localStorage.setItem(storageKey(), JSON.stringify(sessionWith('expired-token', -60)));

    expect(await tokenOnNextRead(connect())).toBe('Bearer refreshed-token');
    expect(sent.some(({ headers }) => headers.get('Authorization') === 'Bearer expired-token')).toBeFalse();
  });

  it('goes back to the anon key on the next request after sign-out', async () => {
    const client = connect();
    await client.auth.signInWithPassword({ email: user.email, password: 'secret' });
    await client.auth.signOut({ scope: 'local' });

    expect(await tokenOnNextRead(client)).toBe(`Bearer ${ANON_KEY}`);
    expect(localStorage.getItem(storageKey())).toBeNull();
  });

  it('keeps a session stored under sb-<project ref>-auth-token signed in', async () => {
    localStorage.setItem(storageKey(), JSON.stringify(sessionWith('stored-token')));
    const client = connect();

    expect((await client.auth.getSession()).data.session?.user.id).toBe(user.id);
    expect(await tokenOnNextRead(client)).toBe('Bearer stored-token');
  });

  it('picks up the session from a password recovery link and clears it from the URL', async () => {
    const before = window.location.href;
    const { access_token, refresh_token, expires_at } = sessionWith('recovery-token');
    try {
      window.history.replaceState(
        null,
        '',
        `#access_token=${access_token}&refresh_token=${refresh_token}&expires_in=3600&expires_at=${expires_at}&token_type=bearer&type=recovery`,
      );
      const client = connect();
      const recovered = new Promise<string | undefined>((resolve) => {
        client.auth.onAuthStateChange((event, session) => {
          if (event === 'PASSWORD_RECOVERY') {
            resolve(session?.access_token);
          }
        });
      });

      expect(await recovered).toBe('recovery-token');
      expect(window.location.hash).toBe('');
      expect(storedToken()).toBe('recovery-token');
    } finally {
      window.history.replaceState(null, '', before);
    }
  });

  it('gives the same public URL for a stored picture, with or without a trailing slash', () => {
    const expected = `https://${project}.supabase.co/storage/v1/object/public/landing-images/hero/a.png`;
    const withSlash = createBrowserClient(`https://${project}.supabase.co/`, ANON_KEY);
    clients.push(withSlash);

    for (const client of [connect(), withSlash]) {
      expect(client.storage.from('landing-images').getPublicUrl('hero/a.png').data.publicUrl).toBe(expected);
    }
  });
});
