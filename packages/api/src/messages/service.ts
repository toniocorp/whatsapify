import { extractSpotifyTrackIds, normalizeTimestamp } from '@whatsapify/core';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { messages, userAliases, users } from '../db/schema.js';

type MessageRow = typeof messages.$inferSelect;
type NewMessage = Omit<MessageRow, 'id' | 'userId'> & { userId?: string };
type MessageChanges = Partial<Pick<MessageRow, 'authorPseudo' | 'body' | 'sentAt'>>;

const fields = {
  id: messages.id,
  chatId: messages.chatId,
  sourceMessageId: messages.sourceMessageId,
  userId: messages.userId,
  authorName: sql<string>`coalesce(${users.preferredPseudo}, ${messages.authorPseudo})`,
  body: messages.body,
  sentAt: messages.sentAt,
};

function present(row: Omit<MessageRow, 'authorPseudo'> & { authorName: string }) {
  return { ...row, authorId: row.authorName, spotifyTrackIds: extractSpotifyTrackIds(row.body) };
}

export function messageService(binding: D1Database) {
  const db = drizzle(binding);
  const select = () =>
    db.select(fields).from(messages).innerJoin(users, eq(users.id, messages.userId));

  return {
    async create(input: NewMessage) {
      const { chatId, sourceMessageId, authorPseudo, userId, body, sentAt } = input;
      const candidate = userId ?? crypto.randomUUID().replaceAll('-', '');
      const noReplay = sql`not exists (
        select 1 from ${messages} where ${messages.chatId} = ${chatId}
        and ${messages.sourceMessageId} = ${sourceMessageId}
      )`;
      const [, , inserted, rows] = await db.batch([
        db.insert(users).select(sql`select ${candidate}, null, null
          where ${Number(userId === undefined)} and ${noReplay}
          and not exists (select 1 from user_aliases where chat_id = ${chatId} and pseudo = ${authorPseudo})`),
        db
          .insert(userAliases)
          .select(sql`select ${chatId}, ${authorPseudo}, ${candidate}
          where ${noReplay} and exists (select 1 from users where id = ${candidate})`)
          .onConflictDoNothing({ target: [userAliases.chatId, userAliases.pseudo] }),
        db
          .insert(messages)
          .select(sql`select null, ${chatId}, ${sourceMessageId}, ${authorPseudo}, user_id, ${body}, ${normalizeTimestamp(sentAt)}
          from user_aliases where chat_id = ${chatId} and pseudo = ${authorPseudo}
          and (${Number(userId === undefined)} or user_id = ${candidate})`)
          .onConflictDoNothing({ target: [messages.chatId, messages.sourceMessageId] })
          .returning({ id: messages.id }),
        select().where(
          and(eq(messages.chatId, chatId), eq(messages.sourceMessageId, sourceMessageId)),
        ),
      ]);
      return { created: inserted.length > 0, message: rows[0] && present(rows[0]) };
    },

    async list({ chatId, after, limit }: { chatId?: string; after?: number; limit: number }) {
      const rows = await select()
        .where(
          and(
            chatId === undefined ? undefined : eq(messages.chatId, chatId),
            after === undefined ? undefined : gt(messages.id, after),
          ),
        )
        .orderBy(asc(messages.id))
        .limit(limit + 1);
      const items = rows.slice(0, limit).map(present);
      return { items, nextCursor: rows.length > limit ? items[items.length - 1].id : null };
    },

    async get(id: number) {
      const row = await select().where(eq(messages.id, id)).get();
      return row && present(row);
    },

    async update(id: number, { authorPseudo, ...changes }: MessageChanges) {
      const values = {
        ...changes,
        ...(changes.sentAt === undefined ? {} : { sentAt: normalizeTimestamp(changes.sentAt) }),
      };
      if (authorPseudo === undefined) {
        const [, rows] = await db.batch([
          db.update(messages).set(values).where(eq(messages.id, id)),
          select().where(eq(messages.id, id)),
        ]);
        return { message: rows[0] && present(rows[0]), conflict: false };
      }

      // A spelling change can add an alias for the current author. A pseudo
      // already owned by another user requires explicit reconciliation.
      const [, updated, rows] = await db.batch([
        db
          .insert(userAliases)
          .select(sql`select chat_id, ${authorPseudo}, user_id from messages where id = ${id}`)
          .onConflictDoNothing({ target: [userAliases.chatId, userAliases.pseudo] }),
        db
          .update(messages)
          .set({ ...values, authorPseudo })
          .where(
            and(
              eq(messages.id, id),
              sql`exists (select 1 from ${userAliases}
            where ${userAliases.chatId} = ${messages.chatId} and ${userAliases.pseudo} = ${authorPseudo}
            and ${userAliases.userId} = ${messages.userId})`,
            ),
          )
          .returning({ id: messages.id }),
        select().where(eq(messages.id, id)),
      ]);
      return { message: rows[0] && present(rows[0]), conflict: !updated.length && !!rows[0] };
    },

    async remove(id: number) {
      const [removed] = await db
        .delete(messages)
        .where(eq(messages.id, id))
        .returning({ id: messages.id });
      return removed !== undefined;
    },
  };
}
