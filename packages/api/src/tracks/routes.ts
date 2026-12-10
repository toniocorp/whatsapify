import type { OpenAPIHono } from '@hono/zod-openapi';
import { createRoute, z } from '@hono/zod-openapi';
import { SpotifyRequestError } from '@whatsapify/core';

import type { WorkerEnv } from '../bindings.js';
import { chatIdSchema, error, json } from '../contract.js';
import { messageAuthErrors, requireApiToken } from '../message-auth.js';
import { spotifyTokenService } from '../spotify-token.js';
import { trackService } from './service.js';

const track = z.object({
  id: z.string().regex(/^[A-Za-z0-9]{22}$/),
  name: z.string(),
  album: z.object({ id: z.string().nullable(), name: z.string(), imageUrl: z.string().nullable() }),
  artists: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      href: z.string().nullable(),
      uri: z.string().nullable(),
      imageUrl: z.string().nullable(),
    }),
  ),
  durationMs: z.number().int().nonnegative(),
  explicit: z.boolean(),
  popularity: z.number().int().min(0),
  previewUrl: z.string().nullable(),
  href: z.string().nullable(),
  uri: z.string().nullable(),
});
const artist = z.object({
  id: z.string().regex(/^[A-Za-z0-9]{22}$/),
  name: z.string(),
  href: z.string().nullable(),
  uri: z.string().nullable(),
  imageUrl: z.string().nullable(),
  genres: z.array(z.string()),
});
const idParams = z.object({ id: z.string().regex(/^[A-Za-z0-9]{22}$/) });
const pageQuery = z.object({
  after: z
    .string()
    .regex(/^[A-Za-z0-9]{22}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const listTracks = createRoute({
  method: 'get',
  path: '/v1/spotify/tracks',
  tags: ['Spotify'],
  summary: 'List stored Spotify tracks',
  security: [{ apiBearer: [] }],
  request: { query: pageQuery },
  responses: {
    200: {
      description: 'Stored Spotify tracks',
      content: json(z.object({ items: z.array(track), nextCursor: z.string().nullable() })),
    },
    ...messageAuthErrors,
  },
});
const getTrack = createRoute({
  method: 'get',
  path: '/v1/spotify/tracks/{id}',
  tags: ['Spotify'],
  summary: 'Get a stored Spotify track',
  security: [{ apiBearer: [] }],
  request: { params: idParams },
  responses: {
    200: { description: 'Stored Spotify track', content: json(track) },
    404: error('Track not found'),
    ...messageAuthErrors,
  },
});
const listArtists = createRoute({
  method: 'get',
  path: '/v1/spotify/artists',
  tags: ['Spotify'],
  summary: 'List stored Spotify artists',
  security: [{ apiBearer: [] }],
  request: { query: pageQuery },
  responses: {
    200: {
      description: 'Stored Spotify artists',
      content: json(z.object({ items: z.array(artist), nextCursor: z.string().nullable() })),
    },
    ...messageAuthErrors,
  },
});
const getArtist = createRoute({
  method: 'get',
  path: '/v1/spotify/artists/{id}',
  tags: ['Spotify'],
  summary: 'Get a stored Spotify artist',
  security: [{ apiBearer: [] }],
  request: { params: idParams },
  responses: {
    200: { description: 'Stored Spotify artist', content: json(artist) },
    404: error('Artist not found'),
    ...messageAuthErrors,
  },
});

const byMessage = createRoute({
  method: 'get',
  path: '/v1/messages/{id}/tracks',
  tags: ['Messages'],
  summary: 'Fetch Spotify metadata for tracks in a message',
  security: [{ apiBearer: [] }],
  request: { params: z.object({ id: z.coerce.number().int().positive() }) },
  responses: {
    200: {
      description: 'Spotify tracks found in the message',
      content: json(z.object({ messageId: z.number(), tracks: z.array(track) })),
    },
    404: error('Message not found'),
    429: error('Spotify rate or quota limit reached'),
    502: error('Spotify could not fetch the track'),
    ...messageAuthErrors,
  },
});

const sync = createRoute({
  method: 'post',
  path: '/v1/messages/tracks/sync',
  tags: ['Messages'],
  summary: 'Fetch and store Spotify metadata for every stored message',
  security: [{ apiBearer: [] }],
  request: {
    body: {
      required: true,
      content: json(
        z.object({
          chatId: chatIdSchema.optional(),
          limit: z.number().int().min(1).max(100).default(25),
        }),
      ),
    },
  },
  responses: {
    200: {
      description: 'Synchronization result',
      content: json(
        z.object({
          tracks: z.array(track),
          synced: z.number().int().nonnegative(),
          failed: z.array(z.string().regex(/^[A-Za-z0-9]{22}$/)),
          remaining: z.number().int().nonnegative(),
        }),
      ),
    },
    429: error('Spotify rate or quota limit reached'),
    502: error('Spotify could not fetch a track'),
    ...messageAuthErrors,
  },
});

const artistGenresSync = createRoute({
  method: 'post',
  path: '/v1/messages/artists/genres/sync',
  tags: ['Messages'],
  summary: 'Fetch and store missing Spotify artist genres',
  security: [{ apiBearer: [] }],
  request: {
    body: {
      required: true,
      content: json(
        z.object({
          chatId: chatIdSchema.optional(),
          limit: z.number().int().min(1).max(100).default(50),
        }),
      ),
    },
  },
  responses: {
    200: {
      description: 'Artist genre synchronization progress',
      content: json(
        z.object({
          synced: z.number().int().nonnegative(),
          failed: z.number().int().nonnegative(),
          remaining: z.number().int().nonnegative(),
        }),
      ),
    },
    429: error('Spotify rate or quota limit reached'),
    502: error('Spotify could not fetch artist metadata'),
    ...messageAuthErrors,
  },
});

const syncStatus = createRoute({
  method: 'get',
  path: '/v1/messages/tracks/sync/status',
  tags: ['Messages'],
  summary: 'Get the latest background Spotify sync result',
  security: [{ apiBearer: [] }],
  responses: {
    200: {
      description: 'Latest sync result, or null if no scheduled sync has run',
      content: json(
        z.object({
          lastRunAt: z.string().nullable(),
          result: z.unknown().nullable(),
        }),
      ),
    },
    ...messageAuthErrors,
  },
});

const musicBrainzSync = createRoute({
  method: 'post',
  path: '/v1/messages/tracks/musicbrainz-sync',
  tags: ['Messages'],
  summary: 'Backfill missing artist genres from MusicBrainz',
  security: [{ apiBearer: [] }],
  request: {
    body: {
      required: true,
      content: json(
        z.object({
          chatId: chatIdSchema.optional(),
          limit: z.number().int().min(1).max(50).default(25),
        }),
      ),
    },
  },
  responses: {
    200: {
      description: 'MusicBrainz synchronization progress',
      content: json(
        z.object({
          synced: z.number().int().nonnegative(),
          remaining: z.number().int().nonnegative(),
        }),
      ),
    },
    ...messageAuthErrors,
  },
});

export function registerTrackRoutes(app: OpenAPIHono<WorkerEnv>) {
  app.use('/v1/spotify/tracks', requireApiToken);
  app.use('/v1/spotify/tracks/*', requireApiToken);
  app.use('/v1/spotify/artists', requireApiToken);
  app.use('/v1/spotify/artists/*', requireApiToken);
  app.use('/v1/messages/*/tracks', requireApiToken);
  app.use('/v1/messages/tracks/*', requireApiToken);
  app.openapi(listTracks, async (context) => {
    const page = await trackService(context.env.DB).listTracks(context.req.valid('query'));
    return context.json(page, 200);
  });
  app.openapi(getTrack, async (context) => {
    const row = await trackService(context.env.DB).getTrack(context.req.valid('param').id);
    if (!row) return context.json({ error: 'Track not found.' }, 404);
    return context.json(row, 200);
  });
  app.openapi(listArtists, async (context) => {
    const page = await trackService(context.env.DB).listArtists(context.req.valid('query'));
    return context.json(page, 200);
  });
  app.openapi(getArtist, async (context) => {
    const row = await trackService(context.env.DB).getArtist(context.req.valid('param').id);
    if (!row) return context.json({ error: 'Artist not found.' }, 404);
    return context.json(row, 200);
  });
  app.openapi(byMessage, async (context) => {
    try {
      const messageId = context.req.valid('param').id;
      const tracks = await trackService(
        context.env.DB,
        spotifyTokenService(context.env),
      ).forMessage(messageId);
      if (!tracks) return context.json({ error: 'Message not found.' }, 404);
      return context.json({ messageId, tracks }, 200);
    } catch (error) {
      if (error instanceof Error && /no such (?:table|column)/i.test(error.message)) {
        return context.json(
          {
            error:
              'The D1 schema is missing the Spotify tables. Apply migration 0004_spotify_tracks.sql.',
          },
          503,
        );
      }
      if (
        error instanceof Error &&
        /client-credentials authentication is not configured/i.test(error.message)
      ) {
        return context.json(
          {
            error:
              'SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are not configured for the API Worker.',
          },
          503,
        );
      }
      if (error instanceof SpotifyRequestError && error.status === 429) {
        if (error.retryAfter !== null) context.header('Retry-After', String(error.retryAfter));
        return context.json(
          {
            error:
              error.reason === 'QUOTA_EXCEEDED'
                ? 'Spotify quota exceeded. Retry later.'
                : 'Spotify rate limit reached. Retry later.',
          },
          429,
        );
      }
      console.error('Spotify message track lookup failed', error);
      return context.json(
        {
          error: 'Spotify could not fetch the track.',
          detail: error instanceof Error ? error.message : String(error),
        },
        502,
      );
    }
  });
  app.openapi(sync, async (context) => {
    try {
      const body = context.req.valid('json');
      const result = await trackService(
        context.env.DB,
        spotifyTokenService(context.env),
        context.env.KV,
      ).syncAll(body.chatId, body.limit);
      return context.json(result, 200);
    } catch (error) {
      if (error instanceof Error && /no such (?:table|column)/i.test(error.message)) {
        return context.json(
          {
            error:
              'The D1 schema is missing the Spotify tables. Apply migration 0004_spotify_tracks.sql.',
          },
          503,
        );
      }
      if (
        error instanceof Error &&
        /client-credentials authentication is not configured/i.test(error.message)
      ) {
        return context.json(
          {
            error:
              'SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are not configured for the API Worker.',
          },
          503,
        );
      }
      if (error instanceof SpotifyRequestError && error.status === 429) {
        if (error.retryAfter !== null) context.header('Retry-After', String(error.retryAfter));
        return context.json(
          {
            error:
              error.reason === 'QUOTA_EXCEEDED'
                ? 'Spotify quota exceeded. Retry later.'
                : 'Spotify rate limit reached. Retry later.',
          },
          429,
        );
      }
      console.error('Spotify message track sync failed', error);
      return context.json(
        {
          error: 'Spotify could not fetch a track.',
          detail: error instanceof Error ? error.message : String(error),
        },
        502,
      );
    }
  });
  app.openapi(artistGenresSync, async (context) => {
    try {
      const body = context.req.valid('json');
      const result = await trackService(
        context.env.DB,
        spotifyTokenService(context.env),
        context.env.KV,
      ).syncGenres(body.chatId, body.limit);
      return context.json(result, 200);
    } catch (error) {
      if (error instanceof Error && /no such (?:table|column)/i.test(error.message)) {
        return context.json(
          {
            error:
              'The D1 schema is missing the Spotify tables. Apply migration 0004_spotify_tracks.sql.',
          },
          503,
        );
      }
      if (
        error instanceof Error &&
        /client-credentials authentication is not configured/i.test(error.message)
      ) {
        return context.json(
          {
            error:
              'SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are not configured for the API Worker.',
          },
          503,
        );
      }
      console.error('Spotify artist genre sync failed', error);
      return context.json(
        {
          error: 'Spotify could not fetch artist metadata.',
          detail: error instanceof Error ? error.message : String(error),
        },
        502,
      );
    }
  });
  app.openapi(syncStatus, async (context) => {
    const raw = await context.env.KV.get('spotify:sync:last-result');
    if (!raw) return context.json({ lastRunAt: null, result: null }, 200);
    try {
      const value = JSON.parse(raw) as { lastRunAt?: unknown; result?: unknown };
      return context.json(
        {
          lastRunAt: typeof value.lastRunAt === 'string' ? value.lastRunAt : null,
          result: value.result ?? null,
        },
        200,
      );
    } catch {
      return context.json({ lastRunAt: null, result: null }, 200);
    }
  });
  app.openapi(musicBrainzSync, async (context) => {
    const body = context.req.valid('json');
    const result = await trackService(context.env.DB).syncMusicBrainz(body.chatId, body.limit);
    return context.json(result, 200);
  });
}
