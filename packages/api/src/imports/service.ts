import type { ExportMessage } from '@whatsapify/core';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { messages, userAliases, users } from '../db/schema.js';

const maxPayloadUnits = 64 * 1024;

function* packMessages(input: Iterable<ExportMessage>) {
  let rows: string[] = [];
  let size = 0;
  const candidates = new Map<string, string>();
  for (const row of input) {
    let candidate = candidates.get(row.authorPseudo);
    if (!candidate) {
      candidate = crypto.randomUUID().replaceAll('-', '');
      candidates.set(row.authorPseudo, candidate);
    }
    const packed = JSON.stringify({ ...row, candidate, sourceId: 'import:' + crypto.randomUUID() });
    if (rows.length && size + packed.length + 1 > maxPayloadUnits) {
      yield '[' + rows.join(',') + ']';
      rows = [];
      size = 0;
    }
    rows.push(packed);
    size += packed.length + 1;
  }
  if (rows.length) yield '[' + rows.join(',') + ']';
}

export async function ingestMessages(binding: D1Database, chatId: string, input: ExportMessage[]) {
  const db = drizzle(binding);
  const statements = [];
  for (const payload of packMessages(input)) {
    const source = sql`select
      cast(key as integer) as ordinal, json_extract(value, '$.authorPseudo') as pseudo,
      json_extract(value, '$.candidate') as candidate, json_extract(value, '$.sourceId') as source_id,
      json_extract(value, '$.sentAt') as sent_at, json_extract(value, '$.body') as body
      from json_each(${payload})`;

    const missingUsers = db.insert(users).select(sql`
      select distinct src.candidate, null, null, null, null from (${source}) src
      where not exists (select 1 from user_aliases where chat_id = ${chatId} and pseudo = src.pseudo)`);
    const aliases = db
      .insert(userAliases)
      .select(sql`
      select distinct ${chatId}, src.pseudo, src.candidate from (${source}) src
      where exists (select 1 from users where id = src.candidate)`)
      .onConflictDoNothing({ target: [userAliases.chatId, userAliases.pseudo] });
    const insert = db
      .insert(messages)
      .select(sql`
      with ranked as (
        select src.*, a.user_id, row_number() over (
          partition by a.user_id, src.sent_at, src.body order by src.ordinal
        ) as keep_row
        from (${source}) src
        join user_aliases a on a.chat_id = ${chatId} and a.pseudo = src.pseudo
      )
      select null, ${chatId}, r.source_id, r.pseudo, r.user_id, r.body, r.sent_at
      from ranked r
      where r.keep_row = 1 and not exists (
        select 1 from messages m where m.chat_id = ${chatId}
        and m.user_id = r.user_id and m.sent_at = r.sent_at and m.body = r.body
      )
      order by r.ordinal`)
      .returning({ id: messages.id });
    statements.push(missingUsers, aliases, insert);
  }

  const [first, ...rest] = statements;
  if (!first) return 0;
  // Keep the duplicate check and all writes in one D1 transaction, including across chunks.
  const results = await db.batch([first, ...rest]);
  // D1 changes can include participant inserts from the trigger.
  return results.reduce((count, result) => count + (Array.isArray(result) ? result.length : 0), 0);
}
