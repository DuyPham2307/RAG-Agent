import { readFileSync, existsSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';

let client, adminClient;
const hooks = registerHooks({ resolve(specifier, context, next) {
  if (specifier.endsWith('/lib/supabase/server')) return { url: 'data:text/javascript,export const getClient = () => globalThis.authTestClient(); export const getAdminClient = () => globalThis.authTestAdminClient()', shortCircuit: true };
  if (specifier.startsWith('@/lib/')) return next(new URL(`../${specifier.slice(2)}${specifier.endsWith('.mjs') ? '' : '.ts'}`, import.meta.url).href, context);
  if (specifier === '../origin') return next('../origin.ts', context);
  if (specifier === 'next/server') return next('next/server.js', context);
  return next(specifier, context);
}, load(url, context, next) {
  if (url.startsWith('file:') && /\/(?:app|lib)\/.*\.ts$/.test(new URL(url).pathname)) {
    const source = readFileSync(fileURLToPath(url), 'utf8');
    return { format: 'module', source: stripTypeScriptTypes(source, { mode: 'transform' }), shortCircuit: true };
  }
  return next(url, context);
}});
globalThis.authTestClient = () => client;
globalThis.authTestAdminClient = () => adminClient;
process.env.SITE_URL = 'https://an-yen.example';
const request = (path, init) => new Request(`https://untrusted.example/auth/${path}`, init);
const load = async (path) => {
  const url = new URL(`../app/auth/${path}/route.ts`, import.meta.url);
  assert.ok(existsSync(url), `Missing ${path} route`);
  return import(url);
};

test('Google OAuth receives only the configured callback URL', async () => {
  let options;
  client = { auth: { signInWithOAuth: async (value) => {
    options = value;
    return { data: { url: 'https://supabase.example/authorize' } };
  } } };
  const response = await (await load('login')).GET(request('login?next=https://evil.example'));
  assert.equal(response.headers.get('location'), 'https://supabase.example/authorize');
  assert.equal(options.provider, 'google');
  assert.equal(options.options.redirectTo, 'https://an-yen.example/auth/callback');
});

test('callback sends an allowlisted verified admin to the admin landing page', async () => {
  process.env.KNOWLEDGE_ADMIN_EMAILS = 'ADMIN@example.com';
  client = {
    auth: { signOut: async () => ({}), exchangeCodeForSession: async () => ({ data: { session: { access_token: 'token' } }, error: null }), getUser: async () => ({ data: { user: { id: 'admin', email: 'admin@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' } }, error: null }) },
  };
  const { GET } = await load('callback');
  const response = await GET(request('callback?code=test-code'));
  assert.equal(response.headers.get('location'), 'https://an-yen.example/admin/knowledge');
  delete process.env.KNOWLEDGE_ADMIN_EMAILS;
});

test('callback denies ordinary accounts even if client submits admin role', async () => {
  process.env.KNOWLEDGE_ADMIN_EMAILS = 'admin@example.com';
  client = {
    auth: { signOut: async () => ({}), exchangeCodeForSession: async () => ({ data: { session: { access_token: 'token' } }, error: null }), getUser: async () => ({ data: { user: { id: 'user', email: 'user@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' } }, error: null }) },
  };
  const { GET } = await load('callback');
  const response = await GET(request('callback?code=test-code&role=admin&next=https://evil.example'));
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('location'), null);
  delete process.env.KNOWLEDGE_ADMIN_EMAILS;
});

test('callback exchanges the code and ignores a supplied next URL', async () => {
  client = { auth: { signOut: async () => ({}), exchangeCodeForSession: async (code) => {
    assert.equal(code, 'test-code');
    return { data: { session: { access_token: 'token' } }, error: null };
  }, getUser: async () => ({ data: { user: { id: 'user' } }, error: null }) } };
  const { GET } = await load('callback');
  assert.equal((await GET(request('callback?code=test-code&next=//evil.example'))).status, 403);
  assert.equal((await GET(request('callback'))).status, 400);
});

test('callback rejects failed exchange, missing session, and failed identity verification', async () => {
  const { GET } = await load('callback');
  for (const [session, exchangeError, status] of [[null, new Error('exchange'), 400], [null, null, 400], [{access_token:'token'}, null, 503]]) {
    client = {auth:{exchangeCodeForSession:async()=>({data:{session},error:exchangeError}), getUser:async()=>({data:{user:null},error:new Error('auth')})}};
    const response = await GET(request('callback?code=test-code'));
    assert.equal(response.status, status);
    assert.equal(response.headers.get('location'), null);
  }
});

test('logout accepts only same-origin POST and redirects with 303', async () => {
  let calls = 0;
  client = { auth: { signOut: async () => { calls++; return { error: null }; } } };
  const route = await load('logout');
  assert.equal(route.GET, undefined);
  assert.equal((await route.POST(request('logout', { method: 'POST', headers: { origin: 'https://evil.example' } }))).status, 403);
  assert.equal(calls, 0);
  assert.equal((await route.POST(request('logout', { method: 'POST', headers: { origin: process.env.SITE_URL } }))).status, 303);
  assert.equal(calls, 1);
});

test('age confirmation updates only the verified user and requires explicit consent', async () => {
  const { POST } = await load('consent');
  let changes;
  client = { auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) }, from: (table) => {
    assert.equal(table, 'profiles');
    return { update: (values) => ({ eq: (key, id) => ({ select: () => ({ single: async () => {
      assert.equal(key, 'id');
      assert.equal(id, 'owner');
      changes = values;
      return { error: null };
    } }) }) }) };
  } };
  const submit = (body) => POST(request('consent', { method: 'POST', headers: { origin: process.env.SITE_URL, 'content-type': 'application/x-www-form-urlencoded' }, body }));
  assert.equal((await submit('adult=no')).status, 400);
  assert.equal(changes, undefined);
  assert.equal((await submit('adult=yes&user_id=other&history=yes')).status, 303);
  assert.deepEqual(changes, { adult: true });
});

test('admin guard rechecks verified identity and revocation on every request', async t => {
  const {requireKnowledgeAdmin} = await import('../lib/knowledge/admin.ts');
  t.after(() => { delete process.env.KNOWLEDGE_ADMIN_EMAILS; });
  const admin = {id:'a',email:' Admin@example.org ',email_confirmed_at:'2026-01-01'};
  let user = admin, error = null;
  client = {auth:{getUser:async()=>({data:{user},error})}};
  process.env.KNOWLEDGE_ADMIN_EMAILS = ' other@example.org, Admin@example.org ';
  assert.equal(await requireKnowledgeAdmin(),admin);
  for (user of [null,{...admin,email_confirmed_at:null},{...admin,is_anonymous:true},{...admin,email:'other@invalid.org',user_metadata:{role:'admin'}}]) assert.equal(await requireKnowledgeAdmin(),null);
  user = admin; error = new Error('expired');
  assert.equal(await requireKnowledgeAdmin(),null);
  error = null;
  for (const config of ['', 'admin@example.org,*','other@example.org']) {
    process.env.KNOWLEDGE_ADMIN_EMAILS = config;
    assert.equal(await requireKnowledgeAdmin(),null);
  }
});

test('verified Google expert claims only their active approval and remains subject to revocation', async () => {
  const { GET } = await load('callback');
  const { requireExpert } = await import('../lib/expert/access.ts');
  const user = { id: 'expert', email: 'Expert@example.com', email_confirmed_at: '2026-01-01',
    identities: [{ provider: 'google', identity_data: { email: 'expert@example.com', email_verified: true } }] };
  let current = user;
  client = { auth: {
    signOut: async () => ({}),
    exchangeCodeForSession: async () => ({ data: { session: { access_token: 'token' } } }),
    getUser: async () => ({ data: { user: current } }),
  } };
  const row = { email: 'expert@example.com', user_id: null, active: true };
  adminClient = { from(table) {
    assert.equal(table, 'experts');
    const filters = [];
    let values;
    const query = {
      select: () => query,
      update: (patch) => { values = patch; return query; },
      eq: (key, value) => { filters.push([key, value]); return query; },
      is: (key, value) => query.eq(key, value),
      maybeSingle: async () => {
        if (!filters.every(([key, value]) => row[key] === value)) return { data: null };
        if (values) Object.assign(row, values);
        return { data: { ...row } };
      },
    };
    return query;
  } };
  assert.equal(await requireExpert(), null);
  current = { ...user, identities: [], user_metadata: { email_verified: true, provider: 'google' } };
  assert.equal((await GET(request('callback?code=test-code'))).status, 403);
  assert.equal(row.user_id, null);
  current = { ...user, email: 'unapproved@example.com', identities: [{ provider: 'google', identity_data: { email: 'unapproved@example.com', email_verified: true } }] };
  assert.equal((await GET(request('callback?code=test-code'))).status, 403);
  current = user;
  assert.equal((await GET(request('callback?code=test-code&next=/chat'))).headers.get('location'), 'https://an-yen.example/expert/knowledge');
  assert.equal(row.user_id, user.id);
  assert.equal(await requireExpert(), user);
  row.user_id = 'someone-else';
  assert.equal((await GET(request('callback?code=test-code'))).status, 403);
  assert.equal(row.user_id, 'someone-else');
  row.user_id = user.id;
  row.active = false;
  assert.equal(await requireExpert(), null);
  assert.equal((await GET(request('callback?code=test-code'))).status, 403);
});

test('expert directory permits admin listing and same-origin preapproval only', async t => {
  const { GET, POST } = await import('../app/api/admin/experts/route.ts');
  process.env.KNOWLEDGE_ADMIN_EMAILS = 'admin@example.com';
  t.after(() => { delete process.env.KNOWLEDGE_ADMIN_EMAILS; });
  let user = { id: 'user', email: 'user@example.com', email_confirmed_at: '2026-01-01' };
  const rows = [];
  client = { auth: { getUser: async () => ({ data: { user } }) } };
  adminClient = { from: () => ({
    insert: async ({ email }) => {
      if (rows.some(row => row.email === email)) return { error: { code: '23505' } };
      rows.push({ email, user_id: null, active: true });
      return {};
    },
    select: () => ({ order: async () => ({ data: rows }) }),
    update: ({ active }) => ({ eq: (_column, email) => ({ select: () => ({ maybeSingle: async () => {
      const row = rows.find(item => item.email === email);
      if (row) row.active = active;
      return { data: row ?? null };
    } }) }) }),
  }) };
  const url = `${process.env.SITE_URL}/api/admin/experts`;
  const post = (email, origin = process.env.SITE_URL) => POST(new Request(url, {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ email, user_id: 'ignored' }),
  }));
  assert.equal((await GET(new Request(url))).status, 403);
  assert.equal((await post('expert@example.com')).status, 403);
  user = { ...user, email: 'admin@example.com' };
  assert.equal((await post('expert@example.com', 'https://other.example')).status, 403);
  assert.equal((await post('not-email')).status, 400);
  assert.equal((await post(' Expert@Example.com ')).status, 201);
  assert.equal((await post('expert@example.com')).status, 409);
  const toggle = (active, origin = process.env.SITE_URL) => POST(new Request(url, {
    method: 'POST', headers: { origin },
    body: new URLSearchParams({ email: 'expert@example.com', action: active ? 'enable' : 'disable' }),
  }));
  assert.equal((await toggle(false, 'https://other.example')).status, 403);
  assert.equal((await toggle(false)).status, 303);
  assert.equal(rows[0].active, false);
  assert.equal((await toggle(true)).status, 303);
  assert.deepEqual(await (await GET(new Request(url))).json(), {
    experts: [{ email: 'expert@example.com', active: true, user_id: null }],
  });
});

test.after(() => hooks.deregister());
