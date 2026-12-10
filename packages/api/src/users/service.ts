import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import {
  chatParticipants,
  chats,
  messageReactions,
  messages,
  userAliases,
  users,
} from '../db/schema.js';

export function userService(binding: D1Database) {
  const db = drizzle(binding);

  return {
    async create(input: { googleEmail?: string | null; preferredPseudo?: string | null }) {
      const [profile] = await db
        .insert(users)
        .values({
          id: crypto.randomUUID().replaceAll('-', ''),
          googleEmail: input.googleEmail?.trim().toLowerCase() ?? null,
          preferredPseudo: input.preferredPseudo ?? null,
        })
        .onConflictDoNothing()
        .returning();
      return profile;
    },
    async list() {
      const rows = await db
        .select({
          id: users.id,
          preferredPseudo: users.preferredPseudo,
          googleEmail: users.googleEmail,
          pseudo: userAliases.pseudo,
          chatName: chats.name,
          chatId: userAliases.chatId,
          canMerge:
            sql<boolean>`users.google_subject is null and users.google_email is null`.mapWith(
              Boolean,
            ),
          messageCount:
            sql<number>`(select count(*) from messages where user_id = users.id)`.mapWith(Number),
        })
        .from(users)
        .leftJoin(userAliases, eq(userAliases.userId, users.id))
        .leftJoin(chats, eq(chats.id, userAliases.chatId));
      const result = new Map<
        string,
        {
          id: string;
          preferredPseudo: string | null;
          googleEmail: string | null;
          aliases: string[];
          messageProfiles: Array<{ chatId: string; chatName: string; pseudo: string }>;
          canMerge: boolean;
          messageCount: number;
        }
      >();
      for (const row of rows) {
        const user = result.get(row.id) ?? {
          id: row.id,
          preferredPseudo: row.preferredPseudo,
          googleEmail: row.googleEmail,
          aliases: [],
          messageProfiles: [],
          canMerge: row.canMerge,
          messageCount: row.messageCount,
        };
        if (row.pseudo) user.aliases.push(row.pseudo);
        if (row.pseudo && row.chatId)
          user.messageProfiles.push({
            chatId: row.chatId,
            chatName: row.chatName ?? row.chatId,
            pseudo: row.pseudo,
          });
        result.set(row.id, user);
      }
      return [...result.values()];
    },
    async authenticateGoogle(googleEmail: string, googleSubject: string, userId?: string) {
      if (userId) {
        return db
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.id, userId),
              eq(users.googleEmail, googleEmail.trim().toLowerCase()),
              eq(users.googleSubject, googleSubject),
            ),
          )
          .get();
      }
      const [profile] = await db
        .update(users)
        .set({ googleSubject })
        .where(
          and(
            eq(users.googleEmail, googleEmail.trim().toLowerCase()),
            or(isNull(users.googleSubject), eq(users.googleSubject, googleSubject)),
            sql`not exists (select 1 from users as other where other.google_subject = ${googleSubject} and other.id <> users.id)`,
          ),
        )
        .returning({ id: users.id });
      return profile;
    },
    async patch(
      userId: string,
      input: { googleEmail?: string | null; preferredPseudo?: string | null },
    ) {
      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId))
        .get();
      if (!existing) return { status: 'missing' as const };
      const googleEmail = input.googleEmail?.trim().toLowerCase() ?? null;
      const [profile] = await db
        .update(users)
        .set({
          ...input,
          ...(input.googleEmail !== undefined
            ? {
                googleEmail,
                // Changing the allowed account invalidates its previous subject binding.
                googleSubject: sql`case when google_email = ${googleEmail} then google_subject else null end`,
              }
            : {}),
        })
        .where(
          and(
            eq(users.id, userId),
            sql`not exists (select 1 from users where google_email = ${googleEmail} and id <> ${userId})`,
          ),
        )
        .returning({
          id: users.id,
          googleEmail: users.googleEmail,
          preferredPseudo: users.preferredPseudo,
        });
      return profile ? { status: 'updated' as const, profile } : { status: 'conflict' as const };
    },
    async merge(sourceId: string, targetId: string) {
      // Only provisional identities can be merged away. The whole move is a
      // D1 batch, including reactions and ownership of the original aliases.
      const canMerge = sql`${sourceId} <> ${targetId}
        and exists (select 1 from users where id = ${targetId})
        and exists (select 1 from users where id = ${sourceId} and google_subject is null and google_email is null)`;
      const [, , , , , , removed] = await db.batch([
        db
          .update(messages)
          .set({ userId: targetId })
          .where(and(eq(messages.userId, sourceId), canMerge)),
        db
          .update(userAliases)
          .set({ userId: targetId })
          .where(and(eq(userAliases.userId, sourceId), canMerge)),
        db
          .insert(messageReactions)
          .select(sql`select message_id, ${targetId}, emoji, reacted_at
          from message_reactions where user_id = ${sourceId} and ${canMerge}`)
          .onConflictDoUpdate({
            target: [messageReactions.messageId, messageReactions.userId],
            set: { emoji: sql`excluded.emoji`, reactedAt: sql`excluded.reacted_at` },
            setWhere: sql`excluded.reacted_at > ${messageReactions.reactedAt}`,
          }),
        db.delete(messageReactions).where(and(eq(messageReactions.userId, sourceId), canMerge)),
        db
          .insert(chatParticipants)
          .select(sql`select chat_id, ${targetId}
          from chat_participants where user_id = ${sourceId} and ${canMerge}`)
          .onConflictDoNothing({ target: [chatParticipants.chatId, chatParticipants.userId] }),
        db.delete(chatParticipants).where(and(eq(chatParticipants.userId, sourceId), canMerge)),
        db
          .delete(users)
          .where(and(eq(users.id, sourceId), canMerge))
          .returning({ id: users.id }),
      ]);
      return removed.length > 0;
    },
  };
}
