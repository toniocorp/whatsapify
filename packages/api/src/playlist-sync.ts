import { extractSpotifyTrackIds, syncPlaylistToTrackOrder } from '@whatsapify/core';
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
  if (!env.SPOTIFY_REFRESH_TOKEN) {
    return {
      chats: configured
        .filter((row) => row.spotifyPlaylistId)
        .map((row) => ({
          chatId: row.id,
          playlistId: row.spotifyPlaylistId,
          error: 'SPOTIFY_REFRESH_TOKEN is required for playlist synchronization.',
        })),
    };
  }
  const getAccessToken = spotifyTokenService(env);

  for (const chat of configured.filter((row) => row.spotifyPlaylistId)) {
    try {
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
      results.push({ chatId: chat.id, playlistId: chat.spotifyPlaylistId, ...result });
    } catch (error) {
      results.push({
        chatId: chat.id,
        playlistId: chat.spotifyPlaylistId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { chats: results };
}
