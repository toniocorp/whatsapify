import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { test } from 'node:test';

import { getPlatformProxy } from 'wrangler';

import app from '../dist/index.js';

test('migrates chat history and imports messages and participants without duplicates', async () => {
  const local = await getPlatformProxy({ persist: false });
  try {
    const { DB } = local.env;
    const migrations = new URL('../migrations/', import.meta.url);
    const files = (await fs.readdir(migrations)).filter((file) => file.endsWith('.sql')).sort();
    const legacyUser = 'a'.repeat(32);
    for (const file of files) {
      if (file === '0003_chats.sql') {
        await DB.batch([
          DB.prepare('insert into users (id) values (?)').bind(legacyUser),
          DB.prepare("insert into user_aliases values ('legacy-chat', 'Legacy author', ?)").bind(
            legacyUser,
          ),
          DB.prepare(
            "insert into messages values (5, 'legacy-chat', 'previous', 'Legacy author', ?, 'Preserved', '2026-07-02T10:00:00.000Z')",
          ).bind(legacyUser),
          DB.prepare(
            "insert into message_reactions values (5, ?, '👍', '2026-07-02T10:00:00.000Z')",
          ).bind(legacyUser),
        ]);
      }
      const sql = await fs.readFile(new URL(file, migrations), 'utf8');
      await DB.batch(
        sql.split('--> statement-breakpoint').map((statement) => DB.prepare(statement.trim())),
      );
    }

    const env = { DB, API_TOKEN: 'import-test-token' };
    const headers = { Authorization: 'Bearer import-test-token' };
    async function request(path, method, status, body) {
      const response = await app.request(
        path,
        {
          method,
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        },
        env,
      );
      const raw = await response.text();
      assert.equal(response.status, status, raw);
      return raw ? JSON.parse(raw) : null;
    }
    const legacy = await request('/v1/chats/legacy-chat', 'GET', 200);
    assert.deepEqual(legacy, { id: 'legacy-chat', whatsappId: 'legacy-chat', name: 'legacy-chat' });
    assert.deepEqual((await request('/v1/chats/legacy-chat/participants', 'GET', 200)).items, [
      { userId: legacyUser, authorName: 'Legacy author' },
    ]);
    assert.equal(
      await DB.prepare('select emoji from message_reactions where message_id = 5').first('emoji'),
      '👍',
    );

    const first = await request('/v1/chats', 'POST', 201, {
      name: 'First chat',
      whatsappId: '123@g.us',
    });
    const other = await request('/v1/chats', 'POST', 201, {
      name: 'Other chat',
      whatsappId: '456@g.us',
    });
    await request('/v1/chats', 'POST', 409, { name: 'Duplicate', whatsappId: first.whatsappId });
    await request('/v1/chats/' + other.id, 'PATCH', 409, { whatsappId: first.whatsappId });
    const renamed = await request('/v1/chats/' + other.id, 'PATCH', 200, { name: 'Renamed' });
    assert.equal(renamed.name, 'Renamed');
    const empty = await request('/v1/chats', 'POST', 201, {
      name: 'Empty',
      whatsappId: '789@g.us',
    });
    await request('/v1/chats/' + empty.id, 'DELETE', 204);
    await request('/v1/chats/' + empty.id, 'GET', 404);
    const page = await request('/v1/chats?limit=1', 'GET', 200);
    assert.equal(page.items.length, 1);
    assert.equal(page.nextCursor, page.items[0].id);
    const body = 'a'.repeat(12_000);
    const timestamp = '[02/07/2026, 12:00:00]';
    const existing = await app.request(
      '/v1/messages',
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: first.id,
          sourceMessageId: 'existing',
          authorPseudo: 'Jane',
          body,
          sentAt: '2026-07-02T10:00:00.000Z',
        }),
      },
      env,
    );
    assert.equal(existing.status, 201);

    const lines = [
      ...Array.from({ length: 7 }, () => timestamp + ' Jane: ' + body),
      timestamp + ' Sam: ' + body,
      timestamp + ' Sam: Different content',
      '[02/07/2026, 12:00:01] Sam: ' + body,
    ];
    async function upload(chatId, status = 200) {
      const form = new FormData();
      form.set('chatId', chatId);
      form.set('timeZone', 'Europe/Brussels');
      form.set('file', new File([lines.join('\n')], 'chat.txt'));
      const response = await app.request(
        '/v1/messages/import',
        { method: 'POST', headers, body: form },
        env,
      );
      const result = await response.json();
      assert.equal(response.status, status, JSON.stringify(result));
      return result;
    }

    const concurrent = await Promise.all([upload(first.id), upload(first.id)]);
    assert.deepEqual(
      concurrent.map(({ inserted }) => inserted).sort((a, b) => a - b),
      [0, 3],
    );
    for (const result of concurrent)
      assert.equal(result.duplicates, lines.length - result.inserted);
    assert.deepEqual(await upload(first.id), {
      status: 'completed',
      inserted: 0,
      duplicates: lines.length,
    });
    assert.deepEqual(await upload(other.id), {
      status: 'completed',
      inserted: 4,
      duplicates: lines.length - 4,
    });

    const total = await DB.prepare('select count(*) as count from messages where chat_id = ?')
      .bind(first.id)
      .first('count');
    assert.equal(total, 4);
    await upload('unknown-chat', 404);
    const firstPath = '/v1/chats/' + first.id;
    const participants = (await request(firstPath + '/participants', 'GET', 200)).items;
    assert.deepEqual(participants.map(({ authorName }) => authorName).sort(), ['Jane', 'Sam']);
    const otherParticipants = (await request('/v1/chats/' + other.id + '/participants', 'GET', 200))
      .items;
    assert.equal(otherParticipants.length, 2);
    assert.ok(
      otherParticipants.every(
        ({ userId }) => !participants.some((person) => person.userId === userId),
      ),
    );

    const jane = participants.find(({ authorName }) => authorName === 'Jane');
    const sam = participants.find(({ authorName }) => authorName === 'Sam');
    await request('/v1/users/' + sam.userId + '/merge', 'POST', 204, { sourceUserId: jane.userId });
    assert.deepEqual(
      (await request(firstPath + '/participants', 'GET', 200)).items.map(({ userId }) => userId),
      [sam.userId],
    );
    await DB.prepare('delete from messages where chat_id = ?').bind(first.id).run();
    assert.equal((await request(firstPath + '/participants', 'GET', 200)).items.length, 1);
    await request(firstPath, 'DELETE', 409);
  } finally {
    await local.dispose();
  }
});
