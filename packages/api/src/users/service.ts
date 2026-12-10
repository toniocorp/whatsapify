import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { chatParticipants, messageReactions, messages, userAliases, users } from '../db/schema.js';

export function userService(binding: D1Database) {
  const db = drizzle(binding);

  const normalize = (value: string) =>
    value
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  const similarity = (left: string, right: string) => {
    if (left === right) return 1;
    if (!left || !right) return 0;
    if (left.length > 1 && right.length > 1 && (left.startsWith(right) || right.startsWith(left))) {
      return 0.86;
    }
    const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
    for (let row = 1; row <= left.length; row++) {
      let diagonal = previous[0];
      previous[0] = row;
      for (let column = 1; column <= right.length; column++) {
        const above = previous[column];
        previous[column] = Math.min(
          previous[column] + 1,
          previous[column - 1] + 1,
          diagonal + (left[row - 1] === right[column - 1] ? 0 : 1),
        );
        diagonal = above;
      }
    }
    return 1 - previous[right.length] / Math.max(left.length, right.length);
  };

  const nameScore = (alias: string, firstName: string, lastName: string) => {
    const normalizedAlias = normalize(alias);
    const normalizedFirstName = normalize(firstName);
    const normalizedLastName = normalize(lastName);
    if (
      normalizedAlias &&
      (normalizedAlias === normalizedFirstName || normalizedAlias === normalizedLastName)
    ) {
      // WhatsApp exports often contain only a first name while Google returns
      // both first and last names. Treat an exact single-name match as a
      // strong candidate instead of averaging it down with the missing name.
      return 0.86;
    }
    const target = normalize(`${firstName} ${lastName}`);
    const targetTokens = target.split(' ').filter(Boolean);
    const aliasTokens = normalizedAlias.split(' ').filter(Boolean);
    if (!targetTokens.length || !aliasTokens.length) return 0;
    const tokenScore =
      targetTokens.reduce(
        (total, token) => total + Math.max(...aliasTokens.map((candidate) => similarity(token, candidate))),
        0,
      ) / targetTokens.length;
    const fullScore = similarity(target, aliasTokens.join(' '));
    return Math.max(tokenScore, fullScore);
  };

  return {
    async list() {
      const rows = await db
        .select({ id: users.id, preferredPseudo: users.preferredPseudo, pseudo: userAliases.pseudo })
        .from(users)
        .leftJoin(userAliases, eq(userAliases.userId, users.id));
      const result = new Map<string, { id: string; preferredPseudo: string | null; aliases: string[] }>();
      for (const row of rows) {
        const user = result.get(row.id) ?? {
          id: row.id,
          preferredPseudo: row.preferredPseudo,
          aliases: [],
        };
        if (row.pseudo) user.aliases.push(row.pseudo);
        result.set(row.id, user);
      }
      return [...result.values()];
    },
    async reconcileGoogleProfile(input: {
      googleSubject: string;
      firstName: string;
      lastName: string;
    }) {
      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.googleSubject, input.googleSubject))
        .get();
      if (existing) {
        const hasMessages = await db
          .select({ id: messages.id })
          .from(messages)
          .where(eq(messages.userId, existing.id))
          .limit(1)
          .get();
        if (hasMessages) return { status: 'linked' as const, userId: existing.id, candidates: [] };
      }

      const fullName = `${input.firstName} ${input.lastName}`.trim();
      const aliases = await db
        .select({ userId: userAliases.userId, pseudo: userAliases.pseudo })
        .from(userAliases)
        .innerJoin(users, eq(users.id, userAliases.userId))
        .where(isNull(users.googleSubject));
      const matches = new Map<string, { score: number; names: Set<string> }>();
      for (const alias of aliases) {
        const score = nameScore(alias.pseudo, input.firstName, input.lastName);
        if (score < 0.68) continue;
        const match = matches.get(alias.userId) ?? { score: 0, names: new Set<string>() };
        match.score = Math.max(match.score, score);
        match.names.add(alias.pseudo);
        matches.set(alias.userId, match);
      }

      const userId = existing?.id ?? crypto.randomUUID().replaceAll('-', '');
      if (!existing) {
        await db.insert(users).values({
          id: userId,
          googleSubject: input.googleSubject,
          preferredPseudo: fullName || 'Google user',
        });
      }
      const ranked = [...matches].sort(([, left], [, right]) => right.score - left.score);
      const candidates = ranked.map(([id, match]) => ({
        userId: id,
        names: [...match.names],
      }));
      const best = ranked[0];
      const secondBest = ranked[1];
      const clearWinner =
        best && (!secondBest || best[1].score - secondBest[1].score >= 0.12);
      if (clearWinner) {
        await this.merge(best[0], userId);
        return { status: 'linked' as const, userId, candidates: [] };
      }
      return {
        status: candidates.length > 1 ? ('choose' as const) : ('new' as const),
        userId,
        candidates,
      };
    },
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
