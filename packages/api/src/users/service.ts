import { and, eq, inArray, isNull, notExists, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import {
  chatParticipants,
  chats,
  messageReactions,
  messages,
  userAliases,
  users,
} from '../db/schema.js';

type UserInput = Partial<
  Pick<typeof users.$inferInsert, 'firstName' | 'lastName' | 'spotifyId' | 'preferredPseudo'>
>;

export function userService(binding: D1Database) {
  const db = drizzle(binding);

  return {
    async create(input: UserInput) {
      const [profile] = await db
        .insert(users)
        .values({
          id: crypto.randomUUID().replaceAll('-', ''),
          spotifyId: input.spotifyId?.trim() ?? null,
          firstName: input.firstName,
          lastName: input.lastName,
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
          firstName: users.firstName,
          lastName: users.lastName,
          preferredPseudo: users.preferredPseudo,
          spotifyId: users.spotifyId,
          pseudo: userAliases.pseudo,
          chatName: chats.name,
          chatId: userAliases.chatId,
          canMerge: sql<boolean>`users.spotify_id is null`.mapWith(Boolean),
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
          firstName: string | null;
          lastName: string | null;
          preferredPseudo: string | null;
          spotifyId: string | null;
          aliases: string[];
          messageProfiles: Array<{ chatId: string; chatName: string; pseudo: string }>;
          canMerge: boolean;
          messageCount: number;
        }
      >();
      for (const row of rows) {
        const user = result.get(row.id) ?? {
          id: row.id,
          firstName: row.firstName,
          lastName: row.lastName,
          preferredPseudo: row.preferredPseudo,
          spotifyId: row.spotifyId,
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
    async authenticateSpotify(spotifyId: string, userId?: string) {
      return db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.spotifyId, spotifyId), userId ? eq(users.id, userId) : undefined))
        .get();
    },
    async linkSpotify(spotifyIds: string[], firstName: string, lastName: string) {
      // Count all matches, including linked namesakes, in the same write as the claim.
      const matches = sql`lower(trim(first_name)) = lower(${firstName.trim()})
        and lower(trim(last_name)) = lower(${lastName.trim()})`;
      const [profile] = await db
        .update(users)
        .set({ spotifyId: spotifyIds[0] })
        .where(
          and(
            isNull(users.spotifyId),
            matches,
            sql`(select count(*) from users where ${matches}) = 1`,
            notExists(
              db.select({ id: users.id }).from(users).where(inArray(users.spotifyId, spotifyIds)),
            ),
          ),
        )
        .returning({ id: users.id });
      return profile;
    },
    async patch(userId: string, input: UserInput) {
      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId))
        .get();
      if (!existing) return { status: 'missing' as const };
      const spotifyId = input.spotifyId?.trim() ?? null;
      const [profile] = await db
        .update(users)
        .set({
          ...input,
          ...(input.spotifyId !== undefined
            ? {
                spotifyId,
              }
            : {}),
        })
        .where(
          and(
            eq(users.id, userId),
            sql`not exists (select 1 from users where spotify_id = ${spotifyId} and id <> ${userId})`,
          ),
        )
        .returning({
          id: users.id,
          spotifyId: users.spotifyId,
          firstName: users.firstName,
          lastName: users.lastName,
          preferredPseudo: users.preferredPseudo,
        });
      return profile ? { status: 'updated' as const, profile } : { status: 'conflict' as const };
    },
    async merge(sourceId: string, targetId: string) {
      // Only provisional identities can be merged away. The whole move is a
      // D1 batch, including reactions and ownership of the original aliases.
      const canMerge = sql`${sourceId} <> ${targetId}
        and exists (select 1 from users where id = ${targetId})
        and exists (select 1 from users where id = ${sourceId} and spotify_id is null)`;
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
