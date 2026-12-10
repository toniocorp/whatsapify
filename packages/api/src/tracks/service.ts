import {
  extractSpotifyTrackIds,
  fetchSpotifyArtist,
  fetchSpotifyTrack,
  SpotifyRequestError,
  type SpotifyTrackFetcher,
  type SpotifyTrack,
} from '@whatsapify/core';
import { asc, eq, gt } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { messages, artists, trackArtists, tracks } from '../db/schema.js';
import { fetchMusicBrainzGenres } from './musicbrainz.js';

function parseGenres(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((genre): genre is string => typeof genre === 'string')
      : [];
  } catch {
    return [];
  }
}

function present(
  track: typeof tracks.$inferSelect,
  artistRows: Array<typeof artists.$inferSelect>,
) {
  return {
    id: track.id,
    name: track.name,
    album: { id: track.albumId, name: track.albumName, imageUrl: track.albumImageUrl },
    artists: artistRows.map(({ id, name, href, uri, imageUrl }) => ({
      id,
      name,
      href,
      uri,
      imageUrl,
    })),
    durationMs: track.durationMs,
    explicit: track.explicit,
    popularity: track.popularity,
    previewUrl: track.previewUrl,
    href: track.href,
    uri: track.uri,
  };
}

export type SpotifyAccessTokenProvider = (forceRefresh?: boolean) => Promise<string>;

const spotifyRequestIntervalMs = 250;

function createSpotifyRateLimitedFetcher(): SpotifyTrackFetcher {
  let queue = Promise.resolve();
  let nextAllowedAt = 0;

  return (url, options) => {
    const request = queue.then(async () => {
      const delay = Math.max(0, nextAllowedAt - Date.now());
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));

      const response = await fetch(url, options);
      const retryAfter = Number(response.headers.get('Retry-After') ?? NaN);
      const serverDelay = Number.isFinite(retryAfter) && retryAfter >= 0 ? retryAfter * 1000 : 0;
      nextAllowedAt = Date.now() + Math.max(spotifyRequestIntervalMs, serverDelay);
      return response;
    });
    queue = request.then(
      () => undefined,
      () => undefined,
    );
    return request;
  };
}

export function trackService(binding: D1Database, getAccessToken?: SpotifyAccessTokenProvider) {
  const db = drizzle(binding);
  const spotifyFetcher = createSpotifyRateLimitedFetcher();

  async function save(track: SpotifyTrack, token: string) {
    const fetchedAt = new Date().toISOString();
    for (const artist of track.artists) {
      const stored = await db.select().from(artists).where(eq(artists.id, artist.id)).get();
      const details =
        stored?.imageUrl && stored.genres !== null
          ? stored
          : await fetchSpotifyArtist(artist.id, token, spotifyFetcher);
      const spotifyGenres = Array.isArray(details.genres)
        ? details.genres
        : parseGenres(details.genres);
      const genres = spotifyGenres.length
        ? spotifyGenres
        : await fetchMusicBrainzGenres(details.name || artist.name);
      await db
        .insert(artists)
        .values({
          ...artist,
          imageUrl: details.imageUrl,
          genres: JSON.stringify(genres),
          fetchedAt,
        })
        .onConflictDoUpdate({
          target: artists.id,
          set: {
            name: details.name,
            href: details.href,
            uri: details.uri,
            imageUrl: details.imageUrl,
            genres: JSON.stringify(genres),
            fetchedAt,
          },
        });
    }
    await db
      .insert(tracks)
      .values({
        id: track.id,
        name: track.name,
        albumId: track.album.id,
        albumName: track.album.name,
        albumImageUrl: track.album.imageUrl,
        durationMs: track.durationMs,
        explicit: track.explicit,
        popularity: track.popularity,
        previewUrl: track.previewUrl,
        href: track.href,
        uri: track.uri,
        fetchedAt,
      })
      .onConflictDoUpdate({
        target: tracks.id,
        set: {
          name: track.name,
          albumId: track.album.id,
          albumName: track.album.name,
          albumImageUrl: track.album.imageUrl,
          durationMs: track.durationMs,
          explicit: track.explicit,
          popularity: track.popularity,
          previewUrl: track.previewUrl,
          href: track.href,
          uri: track.uri,
          fetchedAt,
        },
      });
    await db.delete(trackArtists).where(eq(trackArtists.trackId, track.id));
    await db.insert(trackArtists).values(
      track.artists.map((artist, position) => ({
        trackId: track.id,
        artistId: artist.id,
        position,
      })),
    );
  }

  async function read(ids: string[]) {
    if (!ids.length) return [];
    // Do not turn an arbitrary number of message links into an SQL IN list.
    // D1/SQLite has a finite bound on SQL variables, while a sync can contain
    // thousands of links. These cache tables are intentionally read once and
    // filtered in memory instead.
    const [allTracks, allLinks, allArtists] = await Promise.all([
      db.select().from(tracks),
      db.select().from(trackArtists).orderBy(asc(trackArtists.position)),
      db.select().from(artists),
    ]);
    const requested = new Set(ids);
    const rows = allTracks.filter((row) => requested.has(row.id));
    const links = allLinks.filter((link) => requested.has(link.trackId));
    const artistIds = new Set(links.map((link) => link.artistId));
    const artistRows = allArtists.filter((artist) => artistIds.has(artist.id));
    return ids.flatMap((id) => {
      const track = rows.find((row) => row.id === id);
      if (!track) return [];
      const idsForTrack = links.filter((link) => link.trackId === id).map((link) => link.artistId);
      return [
        present(
          track,
          idsForTrack.flatMap((artistId) => artistRows.filter((artist) => artist.id === artistId)),
        ),
      ];
    });
  }

  async function ensure(ids: string[]) {
    const uniqueIds = [...new Set(ids)];
    const existing = await read(uniqueIds);
    const missing = uniqueIds.filter((id) => !existing.some((track) => track.id === id));
    if (missing.length && !getAccessToken) {
      throw new Error('Spotify client credentials are not configured.');
    }
    let cursor = 0;
    async function fetchNext() {
      while (cursor < missing.length) {
        const id = missing[cursor++];
        let token = await getAccessToken!();
        try {
          await save(await fetchSpotifyTrack(id, token, spotifyFetcher), token);
        } catch (error) {
          if (!(error instanceof SpotifyRequestError) || error.status !== 401) throw error;
          token = await getAccessToken!(true);
          await save(await fetchSpotifyTrack(id, token, spotifyFetcher), token);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(2, missing.length) }, fetchNext));
    return read(uniqueIds);
  }

  async function syncArtistGenres(trackIds: string[], token: string, limit: number) {
    const requested = new Set(trackIds);
    const links = await db.select().from(trackArtists);
    const artistIds = new Set(
      links.filter((link) => requested.has(link.trackId)).map((link) => link.artistId),
    );
    const artistRows = await db.select().from(artists);
    const missingGenres = artistRows.filter(
      (artist) =>
        artistIds.has(artist.id) && (artist.genres === null || artist.genres.trim() === ''),
    );
    const batch = missingGenres.slice(0, limit);

    for (const artist of batch) {
      const details = await fetchSpotifyArtist(artist.id, token, spotifyFetcher);
      await db
        .update(artists)
        .set({
          name: details.name,
          href: details.href,
          uri: details.uri,
          imageUrl: details.imageUrl,
          genres: JSON.stringify(details.genres),
          fetchedAt: new Date().toISOString(),
        })
        .where(eq(artists.id, artist.id));
    }
    return { synced: batch.length, remaining: missingGenres.length - batch.length };
  }

  async function syncMusicBrainzGenres(trackIds: string[], limit: number) {
    const requested = new Set(trackIds);
    const links = await db.select().from(trackArtists);
    const artistIds = new Set(
      links.filter((link) => requested.has(link.trackId)).map((link) => link.artistId),
    );
    const artistRows = await db.select().from(artists);
    const missingGenres = artistRows.filter(
      (artist) =>
        artistIds.has(artist.id) && parseGenres(artist.genres).length === 0,
    );
    const batch = missingGenres.slice(0, limit);
    let synced = 0;
    for (const artist of batch) {
      const genres = await fetchMusicBrainzGenres(artist.name);
      if (!genres.length) continue;
      await db
        .update(artists)
        .set({ genres: JSON.stringify(genres), fetchedAt: new Date().toISOString() })
        .where(eq(artists.id, artist.id));
      synced++;
    }
    return { synced, remaining: missingGenres.length - batch.length };
  }

  return {
    async listTracks({ after, limit }: { after?: string; limit: number }) {
      const rows = await db
        .select()
        .from(tracks)
        .where(after === undefined ? undefined : gt(tracks.id, after))
        .orderBy(asc(tracks.id))
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      const items = await read(page.map((row) => row.id));
      return { items, nextCursor: rows.length > limit ? page[page.length - 1].id : null };
    },
    async getTrack(id: string) {
      return (await read([id]))[0];
    },
    async listArtists({ after, limit }: { after?: string; limit: number }) {
      const rows = await db
        .select()
        .from(artists)
        .where(after === undefined ? undefined : gt(artists.id, after))
        .orderBy(asc(artists.id))
        .limit(limit + 1);
      const items = rows
        .slice(0, limit)
        .map(({ id, name, href, uri, imageUrl, genres }) => ({
          id,
          name,
          href,
          uri,
          imageUrl,
          genres: parseGenres(genres),
        }));
      return { items, nextCursor: rows.length > limit ? items[items.length - 1].id : null };
    },
    async getArtist(id: string) {
      const row = await db.select().from(artists).where(eq(artists.id, id)).get();
      return (
        row && {
          id: row.id,
          name: row.name,
          href: row.href,
          uri: row.uri,
          imageUrl: row.imageUrl,
          genres: parseGenres(row.genres),
        }
      );
    },
    async forMessage(messageId: number) {
      const row = await db
        .select({ body: messages.body })
        .from(messages)
        .where(eq(messages.id, messageId))
        .get();
      if (!row) return undefined;
      return ensure(extractSpotifyTrackIds(row.body));
    },
    async syncAll(chatId?: string, genreLimit = 50) {
      if (chatId) {
        const chatRows = await db
          .select({ body: messages.body })
          .from(messages)
          .where(eq(messages.chatId, chatId));
        const trackIds = chatRows.flatMap(({ body }) => extractSpotifyTrackIds(body));
        const tracks = await ensure(trackIds);
        const genreSync = getAccessToken
          ? await syncArtistGenres(trackIds, await getAccessToken(), genreLimit)
          : { synced: 0, remaining: 0 };
        return { tracks, ...genreSync };
      }
      const rows = await db.select({ body: messages.body }).from(messages);
      const trackIds = rows.flatMap(({ body }) => extractSpotifyTrackIds(body));
      const tracks = await ensure(trackIds);
      const genreSync = getAccessToken
        ? await syncArtistGenres(trackIds, await getAccessToken(), genreLimit)
        : { synced: 0, remaining: 0 };
      return { tracks, ...genreSync };
    },
    async syncMusicBrainz(chatId?: string, limit = 25) {
      const rows = chatId
        ? await db
            .select({ body: messages.body })
            .from(messages)
            .where(eq(messages.chatId, chatId))
        : await db.select({ body: messages.body }).from(messages);
      const trackIds = rows.flatMap(({ body }) => extractSpotifyTrackIds(body));
      return syncMusicBrainzGenres(trackIds, limit);
    },
  };
}
