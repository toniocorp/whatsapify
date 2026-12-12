import {
  averagePostingHour,
  classifyPostingHour,
  extractSpotifyTrackIds,
  formatPostingHour,
  topCountEntries,
} from '@whatsapify/core';
import { and, eq, gte, lt, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { artists, chats, messages, trackArtists, tracks, users } from '../db/schema.js';

type RewindMessage = {
  userId: string;
  authorName: string;
  body: string;
  sentAt: string;
  spotifyId: string | null;
};
type ArtistInfo = {
  name: string;
  imageUrl: string | null;
  genres: string[];
  spotifyUrl: string | null;
};
type UserStats = {
  name: string;
  posts: number;
  tracks: number;
  hours: number[];
  artists: Map<string, number>;
  genres: Map<string, number>;
};
const artistCache = new Map<string, ArtistInfo>();

async function artistForTrack(trackId: string): Promise<ArtistInfo> {
  const cached = artistCache.get(trackId);
  if (cached) return cached;
  try {
    const url = encodeURIComponent(`https://open.spotify.com/track/${trackId}`);
    const response = await fetch(`https://open.spotify.com/oembed?url=${url}`, {
      signal: AbortSignal.timeout(4_000),
    });
    const data = await response.json<{
      author_name?: unknown;
      author_url?: unknown;
      thumbnail_url?: unknown;
    }>();
    const artist = {
      name:
        typeof data.author_name === 'string' && data.author_name.trim()
          ? data.author_name.trim()
          : 'Unknown artist',
      imageUrl: typeof data.thumbnail_url === 'string' ? data.thumbnail_url : null,
      spotifyUrl: typeof data.author_url === 'string' ? data.author_url : null,
      genres: [],
    };
    artistCache.set(trackId, artist);
    return artist;
  } catch {
    return { name: 'Unknown artist', imageUrl: null, genres: [], spotifyUrl: null };
  }
}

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

function addCount(map: Map<string, number>, key: string, amount: number) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

export function rewindService(binding: D1Database) {
  const db = drizzle(binding);

  return {
    async get({
      spotifyId,
      year,
      chatId,
      allTime,
    }: {
      spotifyId: string;
      year: number;
      chatId?: string;
      allTime?: boolean;
    }) {
      // Rewind is scoped to one chat. When no chat is configured, use the
      // first/default chat instead of combining every chat.
      const selectedChat = chatId
        ? await db
            .select({ id: chats.id, name: chats.name, playlistId: chats.spotifyPlaylistId })
            .from(chats)
            .where(eq(chats.id, chatId))
            .get()
        : await db
            .select({ id: chats.id, name: chats.name, playlistId: chats.spotifyPlaylistId })
            .from(chats)
            .orderBy(chats.id)
            .limit(1)
            .get();
      const selectedChatId = selectedChat?.id;
      const start = `${year}-01-01T00:00:00.000Z`;
      const end = `${year + 1}-01-01T00:00:00.000Z`;
      const messageSelection = {
        userId: messages.userId,
        authorName: sql<string>`coalesce(${users.preferredPseudo}, ${messages.authorPseudo})`,
        body: messages.body,
        sentAt: messages.sentAt,
        spotifyId: users.spotifyId,
      };
      const [rows, allRows] = (await Promise.all([
        db
          .select(messageSelection)
          .from(messages)
          .innerJoin(users, eq(users.id, messages.userId))
          .where(
            and(
              gte(messages.sentAt, start),
              lt(messages.sentAt, end),
              selectedChatId === undefined ? undefined : eq(messages.chatId, selectedChatId),
            ),
          ),
        db
          .select(messageSelection)
          .from(messages)
          .innerJoin(users, eq(users.id, messages.userId))
          .where(selectedChatId === undefined ? undefined : eq(messages.chatId, selectedChatId)),
      ])) as [RewindMessage[], RewindMessage[]];
      const statsRows = allTime ? allRows : rows;
      const [storedArtists, storedLinks] = await Promise.all([
        db.select().from(artists),
        db.select().from(trackArtists),
      ]);
      const storedTracks = await db.select().from(tracks);
      const trackNames = new Map(storedTracks.map((track) => [track.id, track.name]));
      const trackImages = new Map(storedTracks.map((track) => [track.id, track.albumImageUrl]));
      const storedById = new Map<string, ArtistInfo>(
        storedArtists.map((artist) => [
          artist.id,
          {
            name: artist.name,
            imageUrl: artist.imageUrl,
            genres: parseGenres(artist.genres),
            spotifyUrl: `https://open.spotify.com/artist/${artist.id}`,
          },
        ]),
      );
      const artistIdsByTrack = new Map<string, string[]>();
      for (const link of storedLinks)
        artistIdsByTrack.set(link.trackId, [
          ...(artistIdsByTrack.get(link.trackId) ?? []),
          link.artistId,
        ]);
      const usersById = new Map<string, UserStats>();
      const trackCounts = new Map<string, number>();
      const trackCountsByUser = new Map<string, Map<string, number>>();
      const trackOccurrences: Array<{ trackId: string; sharedBy: string; sharedAt: string }> = [];
      const allTrackOccurrences: Array<{ trackId: string; sharedBy: string; sharedAt: string }> =
        [];
      const globalHours: number[] = [];
      let currentUserId: string | undefined;
      for (const row of statsRows) {
        const user: UserStats = usersById.get(row.userId) ?? {
          name: row.authorName || 'Unknown poster',
          posts: 0,
          tracks: 0,
          hours: [],
          artists: new Map<string, number>(),
          genres: new Map<string, number>(),
        };
        const trackIds = extractSpotifyTrackIds(row.body);
        const timestamp = new Date(row.sentAt);
        const hour = timestamp.getUTCHours() + timestamp.getUTCMinutes() / 60;
        user.posts++;
        user.tracks += trackIds.length;
        user.hours.push(hour);
        globalHours.push(hour);
        usersById.set(row.userId, user);
        if (row.spotifyId === spotifyId) currentUserId = row.userId;
        const userTracks = trackCountsByUser.get(row.userId) ?? new Map<string, number>();
        for (const trackId of trackIds) {
          addCount(trackCounts, trackId, 1);
          addCount(userTracks, trackId, 1);
          trackOccurrences.push({ trackId, sharedBy: user.name, sharedAt: row.sentAt });
        }
        trackCountsByUser.set(row.userId, userTracks);
      }
      for (const row of allRows) {
        const authorName = row.authorName || 'Unknown poster';
        for (const trackId of extractSpotifyTrackIds(row.body))
          allTrackOccurrences.push({ trackId, sharedBy: authorName, sharedAt: row.sentAt });
      }
      const availableYears = [
        ...new Set(allRows.map((row) => new Date(row.sentAt).getUTCFullYear())),
      ].sort((a, b) => b - a);
      const trackInfo = new Map<string, ArtistInfo[]>();
      await Promise.all(
        [
          ...new Set([...trackCounts.keys(), ...allTrackOccurrences.map(({ trackId }) => trackId)]),
        ].map(async (trackId) => {
          const linked = (artistIdsByTrack.get(trackId) ?? [])
            .map((id) => storedById.get(id))
            .filter((artist): artist is ArtistInfo => Boolean(artist));
          trackInfo.set(trackId, linked.length ? linked : [await artistForTrack(trackId)]);
        }),
      );
      const artistCounts = new Map<string, number>();
      const artistMeta = new Map<
        string,
        { imageUrl: string | null; genres: string[]; spotifyUrl: string | null }
      >();
      for (const [trackId, count] of trackCounts)
        for (const artist of trackInfo.get(trackId) ?? []) {
          addCount(artistCounts, artist.name, count);
          artistMeta.set(artist.name, {
            imageUrl: artist.imageUrl,
            genres: artist.genres,
            spotifyUrl: artist.spotifyUrl,
          });
        }
      for (const [userId, userTracks] of trackCountsByUser) {
        const user = usersById.get(userId)!;
        for (const [trackId, count] of userTracks)
          for (const artist of trackInfo.get(trackId) ?? []) {
            addCount(user.artists, artist.name, count);
            for (const genre of artist.genres) addCount(user.genres, genre, count);
          }
      }
      const ladderRows = [...usersById.entries()].sort(
        ([, a], [, b]) =>
          (allTime ? b.tracks - a.tracks : b.posts - a.posts) || a.name.localeCompare(b.name),
      );
      const current = currentUserId ? usersById.get(currentUserId) : undefined;
      const position = currentUserId ? ladderRows.findIndex(([id]) => id === currentUserId) + 1 : 0;
      const topGenre = current ? topCountEntries(current.genres, 1)[0] : undefined;
      const buddy = topGenre
        ? ladderRows
            .filter(([id]) => id !== currentUserId)
            .map(([id, user]) => ({ id, user, score: user.genres.get(topGenre.name) ?? 0 }))
            .sort((a, b) => b.score - a.score || a.user.name.localeCompare(b.user.name))[0]
        : undefined;
      const posting = { earlyBird: 0, noon: 0, lateOwl: 0 };
      for (const hour of globalHours) {
        const period = classifyPostingHour(hour);
        if (period === 'early bird') posting.earlyBird++;
        else if (period === 'noon') posting.noon++;
        else posting.lateOwl++;
      }
      const userAverageHour = averagePostingHour(current?.hours ?? []);
      const topArtists = topCountEntries(artistCounts, 10).map(({ name, count }) => ({
        name,
        count,
        imageUrl: artistMeta.get(name)?.imageUrl ?? null,
        spotifyUrl: artistMeta.get(name)?.spotifyUrl ?? null,
      }));
      const userArtists = current
        ? topCountEntries(current.artists, 10).map(({ name, count }) => ({
            name,
            count,
            imageUrl: artistMeta.get(name)?.imageUrl ?? null,
            spotifyUrl: artistMeta.get(name)?.spotifyUrl ?? null,
          }))
        : [];
      // Fallback when Spotify cannot rank the artist in the listener's market.
      const userTracks = currentUserId ? trackCountsByUser.get(currentUserId) : undefined;
      const userArtistTrackId =
        userArtists[0] && userTracks
          ? (storedTracks
              .filter(
                (track) =>
                  userTracks.has(track.id) &&
                  trackInfo.get(track.id)?.some((artist) => artist.name === userArtists[0].name),
              )
              .sort((a, b) => b.popularity - a.popularity)[0]?.id ??
            [...userTracks.keys()].find((id) =>
              trackInfo.get(id)?.some((artist) => artist.name === userArtists[0].name),
            ))
          : undefined;
      const sharedArtistTracks = topArtists[0]
        ? trackOccurrences.flatMap((occurrence) => {
            const isSharedArtist = (trackInfo.get(occurrence.trackId) ?? []).some(
              (artist) => artist.name === topArtists[0].name,
            );
            if (!isSharedArtist) return [];
            return [
              {
                name: trackNames.get(occurrence.trackId) ?? occurrence.trackId,
                spotifyUrl: `https://open.spotify.com/track/${occurrence.trackId}`,
                sharedBy: occurrence.sharedBy,
                sharedAt: occurrence.sharedAt,
              },
            ];
          })
        : [];
      sharedArtistTracks.sort((a, b) => a.sharedAt.localeCompare(b.sharedAt));
      const allTracks = allTrackOccurrences.map((occurrence) => ({
        name: trackNames.get(occurrence.trackId) ?? occurrence.trackId,
        artists: (trackInfo.get(occurrence.trackId) ?? [{ name: 'Unknown artist' }]).map(
          (artist) => artist.name,
        ),
        imageUrl:
          trackImages.get(occurrence.trackId) ??
          trackInfo.get(occurrence.trackId)?.[0]?.imageUrl ??
          null,
        spotifyUrl: `https://open.spotify.com/track/${occurrence.trackId}`,
        sharedBy: occurrence.sharedBy,
        sharedAt: occurrence.sharedAt,
      }));
      const genreNames = [
        ...new Set([...usersById.values()].flatMap((user) => [...user.genres.keys()])),
      ];
      const genres = topCountEntries(
        new Map(
          genreNames.map((genre) => [
            genre,
            [...usersById.values()].reduce(
              (total, user) => total + (user.genres.get(genre) ?? 0),
              0,
            ),
          ]),
        ),
        10,
      );
      return {
        year,
        availableYears,
        playlistId: selectedChat?.playlistId ?? null,
        userArtistTrackId: userArtistTrackId ?? null,
        chatName: selectedChat?.name ?? 'Your WhatsApp channel',
        user: {
          name: current?.name ?? 'You',
          tracks: current?.tracks ?? 0,
          posts: current?.posts ?? 0,
          averagePostingTime: formatPostingHour(userAverageHour),
          postingPeriod: classifyPostingHour(userAverageHour),
          topGenre: topGenre?.name ?? 'eclectic',
        },
        rank: { position, totalPosters: ladderRows.length },
        ladder: ladderRows.map(([, user]) => ({
          name: user.name,
          posts: user.posts,
          tracks: user.tracks,
        })),
        topArtists,
        userArtists,
        sharedArtistTracks,
        allTracks,
        posting,
        genres,
        buddy: buddy ? { name: buddy.user.name, score: buddy.score } : null,
      };
    },
  };
}
