import {
  extractSpotifyTrackIds,
  inspectPlaylist,
  syncPlaylistToTrackOrder,
} from '@whatsapify/core';
import { asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { chats, messages } from './db/schema.js';
import { spotifyTokenService } from './spotify-token.js';

export async function syncChatPlaylists(
  binding: D1Database,
  env: Parameters<typeof spotifyTokenService>[0],
  chatId?: string,
) {
  const db = drizzle(binding);
  const configured = chatId
    ? await db.select().from(chats).where(eq(chats.id, chatId))
    : await db.select().from(chats);
  const results: Array<Record<string, unknown>> = [];
  const getAccessToken = spotifyTokenService(env);

  for (const chat of configured.filter((row) => row.spotifyPlaylistId)) {
    const key = playlistHistoryKey(chat.id, chat.spotifyPlaylistId!);
    const previous = await env.KV.get<PlaylistHistory>(key, 'json');
    const attemptedAt = new Date().toISOString();
    try {
      if (!env.SPOTIFY_REFRESH_TOKEN && !(await env.KV.get('spotify:user:refresh-token'))) {
        throw new Error('Spotify account must be connected before synchronizing playlists.');
      }
      const rows = await db
        .select({ body: messages.body })
        .from(messages)
        .where(eq(messages.chatId, chat.id))
        .orderBy(asc(messages.id));
      const trackIds = rows.flatMap(({ body }) => extractSpotifyTrackIds(body));
      const result = await syncPlaylistToTrackOrder(
        chat.spotifyPlaylistId!,
        trackIds,
        ({ forceRefresh }) => getAccessToken(forceRefresh),
        (url, options) => fetch(url, options),
      );
      await env.KV.put(
        key,
        JSON.stringify({
          attemptedAt,
          succeededAt: new Date().toISOString(),
          ...result,
          error: null,
        }),
      );
      results.push({ chatId: chat.id, playlistId: chat.spotifyPlaylistId, ...result });
    } catch (error) {
      await env.KV.put(
        key,
        JSON.stringify({
          ...previous,
          attemptedAt,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      results.push({
        chatId: chat.id,
        playlistId: chat.spotifyPlaylistId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { chats: results };
}

export type PlaylistHistory = {
  attemptedAt: string;
  succeededAt?: string;
  added?: number;
  reordered?: number;
  error: string | null;
};
const playlistHistoryKey = (chatId: string, playlistId: string) =>
  `playlist:history:${chatId}:${playlistId}`;

export async function playlistStatus(
  binding: D1Database,
  env: Parameters<typeof spotifyTokenService>[0],
  chat: typeof chats.$inferSelect,
) {
  const rows = await drizzle(binding)
    .select({ body: messages.body })
    .from(messages)
    .where(eq(messages.chatId, chat.id));
  const ids = rows.flatMap(({ body }) => extractSpotifyTrackIds(body));
  const history = chat.spotifyPlaylistId
    ? await env.KV.get<PlaylistHistory>(playlistHistoryKey(chat.id, chat.spotifyPlaylistId), 'json')
    : null;
  const base = { shared: new Set(ids).size, history };
  if (!chat.spotifyPlaylistId)
    return { ...base, total: null, pending: null, checkedAt: null, error: null };
  try {
    const token = spotifyTokenService(env);
    const counts = await inspectPlaylist(
      chat.spotifyPlaylistId,
      ids,
      ({ forceRefresh }) => token(forceRefresh),
      (url, options) => fetch(url, options),
    );
    return { ...base, ...counts, checkedAt: new Date().toISOString(), error: null };
  } catch (error) {
    return {
      ...base,
      total: null,
      pending: null,
      checkedAt: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
