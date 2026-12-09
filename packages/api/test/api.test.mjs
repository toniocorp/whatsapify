import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseChatExport } from '@whatsapify/core';

import app from '../dist/index.js';

const trackId = 'a'.repeat(22);
const otherTrackId = 'b'.repeat(22);
const playlistId = 'c'.repeat(22);
const playlistRoute = `/v1/spotify/playlists/${playlistId}/tracks`;

function post(path, body, headers = {}) {
  return app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

test('publishes the request and authentication contract', async () => {
  const response = await app.request('/openapi.json');
  assert.equal(response.status, 200);
  const schema = await response.json();
  assert.ok(schema.paths['/v1/exports/analyze'].post.requestBody.required);
  const analyze = schema.paths['/v1/exports/analyze'].post.requestBody.content;
  assert.equal(analyze['multipart/form-data'].schema.properties.file.format, 'binary');
  assert.ok(analyze['application/json']);

  const playlist = schema.paths['/v1/spotify/playlists/{playlistId}/tracks'];
  assert.deepEqual(playlist.post.security, [{ spotifyBearer: [] }]);
  assert.equal(schema.components.securitySchemes.spotifyBearer.scheme, 'bearer');
  assert.deepEqual(
    schema.tags.map(({ name }) => name),
    ['Health', 'Exports', 'Chats', 'Messages', 'Users', 'Spotify'],
  );
  for (const methods of Object.values(schema.paths)) {
    for (const operation of Object.values(methods)) assert.equal(operation.tags.length, 1);
  }
  assert.deepEqual(schema.paths['/v1/chats'].post.tags, ['Chats']);
  assert.deepEqual(schema.paths['/v1/chats/{chatId}/participants'].get.security, [
    { apiBearer: [] },
  ]);
  const upload = schema.paths['/v1/messages/import'].post;
  assert.deepEqual(upload.tags, ['Messages']);
  assert.equal(
    upload.requestBody.content['multipart/form-data'].schema.properties.file.format,
    'binary',
  );
});

test('counts messages independently of links and counts multiline links once', async () => {
  const response = await post('/v1/exports/analyze', {
    text: [
      '[01/01/2026, 12:00:00] Jane: Hi',
      '[01/01/2026, 12:01:00] Jane: Here is a track',
      `https://open.spotify.com/track/${trackId}`,
      '01/01/2026, 12:02 - Sam: Thanks',
    ].join('\n'),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    messageCount: 3,
    messagesByAuthor: [
      { username: 'Jane', count: 2 },
      { username: 'Sam', count: 1 },
    ],
    contributions: [
      {
        username: 'Jane',
        tracks: [`https://open.spotify.com/track/${trackId}`],
      },
    ],
    contributorCount: 1,
    linkCount: 1,
  });
});

test('validates input and extracts unique track IDs', async () => {
  const path = '/v1/tracks/extract';
  const empty = await post(path, { text: '' });
  assert.equal(empty.status, 400);
  const malformed = await app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{',
  });
  assert.equal(malformed.status, 400);
  assert.match(malformed.headers.get('Content-Type'), /^application\/json/);
  const wrongType = await post(path, { text: 'test' }, { 'Content-Type': 'text/plain' });
  assert.equal(wrongType.status, 415);
  const oversized = await post(path, { text: 'a'.repeat(5 * 1024 * 1024) });
  assert.equal(oversized.status, 413);
  const response = await post(path, {
    text: `spotify:track:${trackId} track/${trackId}`,
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { trackIds: [trackId] });
});

test('uses the supplied Spotify token and adds only missing tracks', async (context) => {
  const missing = await post(playlistRoute, { trackIds: [otherTrackId] });
  assert.equal(missing.status, 401);

  const request = context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(url, /api\.spotify\.com\/v1\/playlists\/.*\/items/);
    assert.equal(options.headers.Authorization, 'Bearer spotify-test-token');
    assert.equal(options.redirect, 'manual');
    assert.ok(options.signal instanceof AbortSignal);
    if (options.method === 'POST') {
      assert.deepEqual(JSON.parse(options.body), {
        uris: [`spotify:track:${otherTrackId}`],
      });
      return new Response(null, { status: 201 });
    }
    return Response.json({ items: [{ item: { id: trackId } }], next: null });
  });
  const headers = { Authorization: 'Bearer spotify-test-token' };
  const response = await post(
    playlistRoute,
    { trackIds: [trackId, otherTrackId, otherTrackId] },
    headers,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { added: 1 });
  assert.equal(request.mock.callCount(), 2);

  request.mock.mockImplementation(async () => new Response(null, { status: 401 }));
  const expired = await post(playlistRoute, { trackIds: [trackId] }, headers);
  assert.equal(expired.status, 401);
  assert.equal(expired.headers.get('WWW-Authenticate'), 'Bearer error="invalid_token"');
});

test('protects stored messages and users with the Worker API token', async () => {
  const request = new Request('http://localhost/v1/messages');
  const disabled = await app.request(request);
  assert.equal(disabled.status, 503);

  const env = { API_TOKEN: 'messages-test-token' };
  const unauthorized = await app.request(request, undefined, env);
  assert.equal(unauthorized.status, 401);
  assert.match(unauthorized.headers.get('WWW-Authenticate'), /^Bearer/);

  const wrongToken = await app.request(
    '/v1/messages',
    {
      headers: { Authorization: 'Bearer wrong-token' },
    },
    env,
  );
  assert.equal(wrongToken.status, 401);
  assert.deepEqual(await wrongToken.json(), { error: 'Invalid API token.' });

  const malformed = await app.request(
    '/v1/messages',
    {
      headers: { Authorization: 'Basic credentials' },
    },
    env,
  );
  assert.equal(malformed.status, 400);
  assert.match(malformed.headers.get('WWW-Authenticate'), /invalid_request/);

  const userRoute = await app.request(
    '/v1/users/' + 'a'.repeat(32) + '/merge',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    },
    env,
  );
  assert.equal(userRoute.status, 401);

  const authorized = await app.request(
    '/v1/messages',
    {
      method: 'POST',
      headers: { Authorization: 'Bearer messages-test-token', 'Content-Type': 'application/json' },
      body: '{}',
    },
    env,
  );
  assert.equal(authorized.status, 400);
  assert.deepEqual(await authorized.json(), { error: 'Request did not match the route schema.' });
});

test('uses the export time zone and resolves clock changes by date', () => {
  const options = { timeZone: 'Europe/Brussels', dateOrder: 'DMY', overlap: 'earlier' };
  const input = [
    '[02/01/2026, 12:00:00] Jane: Winter',
    '02/07/2026, 12:00 PM - Jane: Summer',
    '[25/10/2026, 02:30:00] Jane: Repeated hour',
  ].join('\n');
  assert.deepEqual(
    [...parseChatExport(input, options)].map(({ sentAt }) => sentAt),
    ['2026-01-02T11:00:00.000Z', '2026-07-02T10:00:00.000Z', '2026-10-25T00:30:00.000Z'],
  );
  const later = [
    ...parseChatExport('[25/10/2026, 02:30:00] Jane: Repeated hour', {
      ...options,
      overlap: 'later',
    }),
  ];
  assert.equal(later[0].sentAt, '2026-10-25T01:30:00.000Z');
  assert.throws(
    () => [...parseChatExport('[29/03/2026, 02:30:00] Jane: Missing hour', options)],
    /does not exist/,
  );
});

test('analyzes a multipart export without accessing a database', async () => {
  const path = '/v1/exports/analyze';
  async function upload(name, blob) {
    const form = new FormData();
    form.set(name, blob, '_chat.txt');
    return app.request(path, { method: 'POST', body: form });
  }

  const exportText = new Blob(['[01/01/2026, 12:00:00] Jane: Hi\r\n']);
  const response = await upload('file', exportText);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).messageCount, 1);
  const wrongField = await upload('_chat.txt', exportText);
  assert.equal(wrongField.status, 400);
  assert.match((await wrongField.json()).error, /file field/);
  const binary = await upload('file', new Blob([new Uint8Array([0xff])]));
  assert.equal(binary.status, 422);
});

test('reports a missing D1 schema when listing stored messages', async () => {
  const response = await app.request(
    '/v1/messages?limit=25',
    {
      headers: { Authorization: 'Bearer test-token' },
    },
    {
      API_TOKEN: 'test-token',
      DB: {
        prepare() {
          throw new Error('D1_ERROR: no such table: messages: SQLITE_ERROR');
        },
      },
    },
  );
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Apply the database migrations/);
});
