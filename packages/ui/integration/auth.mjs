import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createRequestHandler } from '@remix-run/cloudflare';

import * as build from '../build/server/index.js';

const origin = 'http://localhost:8788';
const handler = createRequestHandler(build, 'test');
const config = {
  GOOGLE_CLIENT_ID: 'test-client-id',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_REDIRECT_URI: origin + '/auth/google/callback',
  SESSION_SECRET: 'a'.repeat(64),
};

function request(path, options = {}, auth = config) {
  return handler(new Request(origin + path, options), {
    auth,
    api: { fetch: async () => Response.json({ status: 'ok' }) },
  });
}

test('protects the dashboard and signs a user in with Google state and PKCE', async (context) => {
  const loggedOut = await request('/dashboard');
  assert.equal(loggedOut.status, 302);
  assert.equal(loggedOut.headers.get('Location'), '/');

  const landing = await request('/');
  assert.equal(landing.status, 200);
  assert.match(await landing.text(), /Continue with Google/);

  const unavailable = await request('/auth/google', {}, {});
  assert.equal(unavailable.headers.get('Location'), '/?login=unavailable');

  const start = await request('/auth/google');
  const authorization = new URL(start.headers.get('Location'));
  assert.equal(authorization.origin, 'https://accounts.google.com');
  assert.equal(authorization.searchParams.get('redirect_uri'), config.GOOGLE_REDIRECT_URI);
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  const state = authorization.searchParams.get('state');
  const challenge = authorization.searchParams.get('code_challenge');
  assert.ok(state);
  assert.ok(challenge);
  const oauthCookie = start.headers.getSetCookie()[0];
  assert.match(oauthCookie, /HttpOnly/i);
  assert.match(oauthCookie, /SameSite=Lax/i);
  const headers = { Cookie: oauthCookie.split(';')[0] };

  const google = context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'manual');
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.equal(options.headers['Content-Type'], 'application/x-www-form-urlencoded');
      const body = new URLSearchParams(options.body);
      assert.equal(body.get('code'), 'test-code');
      assert.equal(body.get('client_secret'), config.GOOGLE_CLIENT_SECRET);
      const verifier = body.get('code_verifier');
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      assert.equal(Buffer.from(digest).toString('base64url'), challenge);
      return Response.json({ access_token: 'test-access-token' });
    }
    assert.equal(url, 'https://openidconnect.googleapis.com/v1/userinfo');
    assert.equal(options.headers.Authorization, 'Bearer test-access-token');
    return Response.json({ sub: 'google-test-subject', name: 'Test User' });
  });

  const rejected = await request('/auth/google/callback?state=wrong&code=test-code', { headers });
  assert.equal(rejected.headers.get('Location'), '/?login=expired');
  assert.equal(google.mock.callCount(), 0);

  const signedIn = await request('/auth/google/callback?state=' + state + '&code=test-code', {
    headers,
  });
  assert.equal(signedIn.headers.get('Location'), '/dashboard');
  assert.equal(google.mock.callCount(), 2);
  const cookies = signedIn.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.match(cookies[0], /whatsapify_oauth=;/);
  assert.match(cookies[1], /HttpOnly/i);
  assert.doesNotMatch(cookies[1], /test-access-token/);

  const sessionHeaders = { Cookie: cookies[1].split(';')[0] };
  const dashboard = await request('/dashboard', { headers: sessionHeaders });
  assert.equal(dashboard.status, 200);
  const html = await dashboard.text();
  assert.match(html.replaceAll('<!-- -->', ''), /Signed in as Test User/);
  assert.equal(dashboard.headers.get('Cache-Control'), 'no-store');
  assert.match(html, /API connected/);
  assert.doesNotMatch(html, /google-test-subject|test-access-token/);

  const crossOrigin = await request('/logout', {
    method: 'POST',
    headers: { ...sessionHeaders, Origin: 'https://elsewhere.example' },
  });
  assert.equal(crossOrigin.status, 403);

  const logout = await request('/logout', {
    method: 'POST',
    headers: { ...sessionHeaders, Origin: origin },
  });
  assert.equal(logout.headers.get('Location'), '/');
  assert.match(logout.headers.getSetCookie()[0], /whatsapify_session=;/);
});

test('does not follow a redirect from the Google token endpoint', async (context) => {
  const start = await request('/auth/google');
  const state = new URL(start.headers.get('Location')).searchParams.get('state');
  const cookie = start.headers.getSetCookie()[0].split(';')[0];
  const google = context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://oauth2.googleapis.com/token');
    assert.equal(options.redirect, 'manual');
    return Response.redirect('https://elsewhere.example', 307);
  });
  const callback = await request('/auth/google/callback?state=' + state + '&code=test-code', {
    headers: { Cookie: cookie },
  });
  assert.equal(callback.headers.get('Location'), '/?login=failed');
  assert.equal(callback.headers.getSetCookie().length, 1);
  assert.equal(google.mock.callCount(), 1);
});
