import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { userService } from '../packages/api/dist/users/service.js';

// The OAuth helper has no runtime dependencies; compile it for Node without a Worker runtime.
const source = readFileSync(
  new URL('../packages/ui/app/lib/spotify.server.ts', import.meta.url),
  'utf8',
);
const compiled = stripTypeScriptTypes(source, { mode: 'strip' });
const { spotifyAuthorizationUrl, fetchSpotifyUser, encryptToken, decryptToken } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
);
const config = {
  clientId: 'client',
  clientSecret: 'secret',
  redirectUri: 'http://127.0.0.1:8788/auth/spotify/callback',
};

test('Spotify authorization uses fresh state and a matching S256 PKCE challenge', async () => {
  const first = await spotifyAuthorizationUrl(config);
  const second = await spotifyAuthorizationUrl(config);
  const url = new URL(first.url);
  assert.equal(url.origin + url.pathname, 'https://accounts.spotify.com/authorize');
  assert.equal(url.searchParams.get('redirect_uri'), config.redirectUri);
  assert.notEqual(first.state, second.state);
  assert.notEqual(first.verifier, second.verifier);
  assert.equal(url.searchParams.get('state'), first.state);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(first.verifier));
  assert.equal(url.searchParams.get('code_challenge'), Buffer.from(digest).toString('base64url'));
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(url.searchParams.get('scope').includes('streaming'));
});

test('Spotify profile uses the immutable account ID and exchanges the verifier', async () => {
  const requests = [];
  const user = await fetchSpotifyUser(config, 'code', 'verifier', async (url, options) => {
    requests.push({ url, options });
    return Response.json(
      requests.length === 1
        ? { access_token: 'access', refresh_token: 'refresh' }
        : { account_id: 'stable', id: 'legacy', display_name: 'Listener' },
    );
  });
  assert.deepEqual(user, { spotifyId: 'stable', name: 'Listener', refreshToken: 'refresh' });
  assert.equal(new URLSearchParams(requests[0].options.body).get('code_verifier'), 'verifier');
  assert.equal(requests[1].options.headers.Authorization, 'Bearer access');
  assert.equal(requests[0].options.redirect, 'manual');
});

test('OAuth errors and a missing refresh credential fail closed', async () => {
  await assert.rejects(
    () =>
      fetchSpotifyUser(config, 'code', 'verifier', async () =>
        Response.json({ error: 'invalid_grant' }, { status: 400 }),
      ),
    (error) => error.providerCode === 'invalid_grant',
  );
  await assert.rejects(() =>
    fetchSpotifyUser(config, 'code', 'verifier', async (url) =>
      Response.json(url.endsWith('/token') ? { access_token: 'access' } : { id: 'id' }),
    ),
  );
});

test('refresh credentials are encrypted and reject a wrong key or tampering', async () => {
  const secret = 'a'.repeat(32);
  const encrypted = await encryptToken('private-refresh-token', secret);
  assert.equal(await decryptToken(encrypted, secret), 'private-refresh-token');
  assert.ok(!Buffer.from(encrypted, 'base64').toString().includes('private-refresh-token'));
  assert.notEqual(encrypted, await encryptToken('private-refresh-token', secret));
  await assert.rejects(() => decryptToken(encrypted, 'b'.repeat(32)));
  const bytes = Buffer.from(encrypted, 'base64');
  bytes[20] ^= 1;
  await assert.rejects(() => decryptToken(bytes.toString('base64'), secret));
});

function database() {
  const db = new DatabaseSync(':memory:');
  const path = new URL('../packages/api/migrations/', import.meta.url);
  const migrations = readdirSync(path)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  for (const name of migrations.filter((name) => !name.startsWith('0003')))
    db.exec(readFileSync(new URL(name, path), 'utf8'));
  db.exec(`INSERT INTO users (id, google_subject, google_email, preferred_pseudo) VALUES ('target', 'old-google', 'old@example.com', 'Listener'), ('source', NULL, NULL, 'Alias');
    INSERT INTO chats (id, whatsapp_id, name) VALUES ('chat', 'wa', 'Chat');
    INSERT INTO user_aliases (chat_id, pseudo, user_id) VALUES ('chat', 'Alias', 'source');
    INSERT INTO messages (id, chat_id, source_message_id, author_pseudo, user_id, body, sent_at) VALUES (1, 'chat', 'message', 'Alias', 'source', 'Music', '2026-01-01T00:00:00Z');
    INSERT INTO chat_participants (chat_id, user_id) VALUES ('chat', 'source');
    INSERT INTO message_reactions (message_id, user_id, emoji, reacted_at) VALUES (1, 'source', '♥', '2026-01-01T00:00:00Z');`);
  db.exec(
    readFileSync(
      new URL(
        migrations.find((name) => name.startsWith('0003')),
        path,
      ),
      'utf8',
    ),
  );
  const binding = {
    prepare(query) {
      let parameters = [];
      return {
        bind(...values) {
          parameters = values;
          return this;
        },
        async raw() {
          const stmt = db.prepare(query);
          stmt.setReturnArrays(true);
          return stmt.all(...parameters);
        },
        async all() {
          return { results: db.prepare(query).all(...parameters), success: true };
        },
        async run() {
          return { meta: db.prepare(query).run(...parameters), success: true };
        },
      };
    },
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const result = await Promise.all(statements.map((statement) => statement.all()));
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { db, users: userService(binding) };
}

test('migration preserves identities and messages but requires explicit Spotify authorization', async () => {
  const { db, users } = database();
  try {
    assert.deepEqual(
      db
        .prepare('PRAGMA table_info(users)')
        .all()
        .map((row) => row.name),
      ['id', 'preferred_pseudo', 'spotify_id'],
    );
    assert.equal(db.prepare('SELECT count(*) AS count FROM messages').get().count, 1);
    assert.equal(await users.authenticateSpotify('old-google'), undefined);
    assert.equal((await users.patch('target', { spotifyId: 'SpotifyCase' })).status, 'updated');
    assert.deepEqual(await users.authenticateSpotify('SpotifyCase'), { id: 'target' });
    assert.equal(await users.authenticateSpotify('spotifycase'), undefined);
    assert.equal(await users.authenticateSpotify('SpotifyCase', 'source'), undefined);
    assert.equal((await users.patch('source', { spotifyId: 'SpotifyCase' })).status, 'conflict');
    assert.equal(await users.create({ spotifyId: 'SpotifyCase' }), undefined);
    await users.patch('target', { preferredPseudo: 'New name' });
    assert.deepEqual(await users.authenticateSpotify('SpotifyCase', 'target'), { id: 'target' });
    await users.patch('target', { spotifyId: null });
    assert.equal(await users.authenticateSpotify('SpotifyCase', 'target'), undefined);
  } finally {
    db.close();
  }
});

test('reconciliation transfers message history and refuses to merge authorized identities away', async () => {
  const { db, users } = database();
  try {
    await users.patch('target', { spotifyId: 'spotify' });
    assert.equal(await users.merge('target', 'source'), false);
    assert.equal(await users.merge('source', 'target'), true);
    for (const table of ['messages', 'user_aliases', 'chat_participants', 'message_reactions'])
      assert.equal(db.prepare(`SELECT user_id FROM ${table}`).get().user_id, 'target');
    assert.deepEqual(await users.authenticateSpotify('spotify'), { id: 'target' });
    assert.equal(db.prepare('SELECT count(*) AS count FROM users').get().count, 1);
  } finally {
    db.close();
  }
});

test('UI callback rejects mismatched state; playback requires a valid, currently authorized session and same origin', async () => {
  const { routes } = await import('../packages/ui/build/server/index.js');
  const login = routes['routes/auth.spotify'].module.loader;
  const callback = routes['routes/auth.spotify_.callback'].module.loader;
  const playback = routes['routes/api.spotify-token'].module.action;
  let authorized = true;
  let fetchCount = 0;
  const context = {
    auth: {
      SPOTIFY_CLIENT_ID: config.clientId,
      SPOTIFY_CLIENT_SECRET: config.clientSecret,
      SPOTIFY_REDIRECT_URI: config.redirectUri,
      SESSION_SECRET: 's'.repeat(32),
      API_TOKEN: 'internal-token',
    },
    api: {
      async fetch(_url, init) {
        assert.equal(init.headers.Authorization, 'Bearer internal-token');
        const identity = JSON.parse(init.body);
        assert.equal(identity.spotifyId, 'listener');
        return Response.json(authorized ? { id: 'existing-user' } : { error: 'revoked' }, {
          status: authorized ? 200 : 403,
        });
      },
    },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    fetchCount++;
    return Response.json(
      String(url).endsWith('/token')
        ? { access_token: 'short-lived', refresh_token: 'refresh-secret', expires_in: 3600 }
        : { account_id: 'listener', display_name: 'Listener' },
    );
  };
  try {
    const started = await login({
      request: new Request('http://127.0.0.1:8788/auth/spotify'),
      context,
    });
    const oauthCookie = started.headers.get('Set-Cookie').split(';')[0];
    const state = new URL(started.headers.get('Location')).searchParams.get('state');
    const rejected = await callback({
      request: new Request(config.redirectUri + '?code=code&state=wrong', {
        headers: { Cookie: oauthCookie },
      }),
      context,
    });
    assert.equal(rejected.headers.get('Location'), '/?login=expired');
    assert.equal(fetchCount, 0);
    const signedIn = await callback({
      request: new Request(config.redirectUri + '?code=code&state=' + state, {
        headers: { Cookie: oauthCookie },
      }),
      context,
    });
    assert.equal(signedIn.headers.get('Location'), '/rewind');
    const session = signedIn.headers
      .getSetCookie()
      .find((value) => value.startsWith('whatsapify_session='));
    assert.ok(session.includes('HttpOnly'));
    const cookie = session.split(';')[0];
    const request = (origin) =>
      new Request('http://127.0.0.1:8788/api/spotify-token', {
        method: 'POST',
        headers: { Cookie: cookie, Origin: origin },
      });
    assert.equal(
      (await playback({ request: request('https://attacker.example'), context })).status,
      403,
    );
    const token = await playback({ request: request('http://127.0.0.1:8788'), context });
    assert.equal(token.status, 200);
    assert.equal(token.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await token.json(), { accessToken: 'short-lived', expiresIn: 3600 });
    authorized = false;
    const before = fetchCount;
    assert.equal(
      (await playback({ request: request('http://127.0.0.1:8788'), context })).status,
      401,
    );
    assert.equal(fetchCount, before);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
