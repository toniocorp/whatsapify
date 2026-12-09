import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { chatParticipants, chats, messages, userAliases, users } from '../db/schema.js';

type ChatInput = Omit<typeof chats.$inferInsert, 'id'>;
type Page = { after?: string; limit: number };

function pageOf<T>(rows: T[], limit: number, cursor: (row: T) => string) {
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit ? cursor(items[items.length - 1]) : null };
}

export function chatService(binding: D1Database) {
  const db = drizzle(binding);
  const get = (id: string) => db.select().from(chats).where(eq(chats.id, id)).get();

  return {
    get,
    async create(input: ChatInput) {
      const [chat] = await db
        .insert(chats)
        .values({ ...input, id: crypto.randomUUID() })
        .onConflictDoNothing({ target: chats.whatsappId })
        .returning();
      return chat;
    },
    async list({ after, limit }: Page) {
      const rows = await db
        .select()
        .from(chats)
        .where(after === undefined ? undefined : gt(chats.id, after))
        .orderBy(asc(chats.id))
        .limit(limit + 1);
      return pageOf(rows, limit, (row) => row.id);
    },
    async update(id: string, changes: Partial<ChatInput>) {
      const [updated] = await db
        .update(chats)
        .set(changes)
        .where(
          and(
            eq(chats.id, id),
            changes.whatsappId === undefined
              ? undefined
              : sql`not exists (
          select 1 from chats other where other.whatsapp_id = ${changes.whatsappId} and other.id <> ${id}
        )`,
          ),
        )
        .returning();
      if (updated) return { chat: updated, conflict: false };
      return { chat: undefined, conflict: !!(await get(id)) };
    },
    async remove(id: string) {
      const [deleted] = await db
        .delete(chats)
        .where(
          and(
            eq(chats.id, id),
            sql`not exists (select 1 from chat_participants where chat_id = ${id})`,
            sql`not exists (select 1 from messages where chat_id = ${id})`,
            sql`not exists (select 1 from user_aliases where chat_id = ${id})`,
          ),
        )
        .returning({ id: chats.id });
      if (deleted) return 'deleted';
      return (await get(id)) ? 'occupied' : 'missing';
    },
    async participants(chatId: string, { after, limit }: Page) {
      const rows = await db
        .select({
          userId: chatParticipants.userId,
          authorName: sql<string | null>`coalesce(${users.preferredPseudo},
          (select m.author_pseudo from ${messages} m where m.chat_id = ${chatId}
            and m.user_id = ${chatParticipants.userId} order by m.sent_at desc, m.id desc limit 1),
          (select min(a.pseudo) from ${userAliases} a where a.chat_id = ${chatId}
            and a.user_id = ${chatParticipants.userId}))`,
        })
        .from(chatParticipants)
        .innerJoin(users, eq(users.id, chatParticipants.userId))
        .where(
          and(
            eq(chatParticipants.chatId, chatId),
            after === undefined ? undefined : gt(chatParticipants.userId, after),
          ),
        )
        .orderBy(asc(chatParticipants.userId))
        .limit(limit + 1);
      return pageOf(rows, limit, (row) => row.userId);
    },
  };
}
