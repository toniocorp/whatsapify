import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { chatParticipants, messageReactions, messages, userAliases, users } from '../db/schema.js';

export function userService(binding: D1Database) {
  const db = drizzle(binding);

  return {
    async merge(sourceId: string, targetId: string) {
      // Only provisional identities can be merged away. The whole move is a
      // D1 batch, including reactions and ownership of the original aliases.
      const canMerge = sql`${sourceId} <> ${targetId}
        and exists (select 1 from users where id = ${targetId})
        and exists (select 1 from users where id = ${sourceId} and google_subject is null)`;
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

    async linkGoogleProfile(userId: string, googleSubject: string, preferredPseudo: string) {
      const [profile] = await db
        .update(users)
        .set({ googleSubject, preferredPseudo })
        .where(
          and(
            eq(users.id, userId),
            or(isNull(users.googleSubject), eq(users.googleSubject, googleSubject)),
            sql`not exists (select 1 from users where google_subject = ${googleSubject} and id <> ${userId})`,
          ),
        )
        .returning({ id: users.id, preferredPseudo: users.preferredPseudo });
      return profile;
    },
  };
}
