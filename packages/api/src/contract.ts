import { createRoute, z } from '@hono/zod-openapi';

export const chatIdSchema = z.string().min(1).max(256);

export const userIdSchema = z.string().regex(/^[a-f0-9]{32}$/);

export const maxRequestBytes = 5 * 1024 * 1024;
export const textInput = z.object({
  text: z.string().min(1).max(maxRequestBytes),
});
export const maxExportFileBytes = 2 * 1024 * 1024;
const exportFileOpenApi = {
  type: 'string',
  format: 'binary',
  description: 'UTF-8 text export, up to 2 MiB',
} as const;
export const exportFile = z
  .custom<File>((value) => value instanceof File)
  .openapi(exportFileOpenApi);

const spotifyId = z.string().regex(/^[A-Za-z0-9]{22}$/);
const count = z.number().int().nonnegative();
const errorSchema = z.object({
  error: z.string(),
});

export function json<T extends z.ZodType>(schema: T) {
  return { 'application/json': { schema } };
}

export function error(description: string) {
  return { description, content: json(errorSchema) };
}

export const inputErrors = {
  400: error('Invalid request body'),
  413: error('Request exceeds 5 MiB'),
  415: error('Expected application/json'),
} as const;

export const health = createRoute({
  method: 'get',
  path: '/health',
  tags: ['Health'],
  summary: 'Check API availability',
  responses: {
    200: {
      description: 'API is running',
      content: json(z.object({ status: z.literal('ok') })),
    },
  },
});

export const analyze = createRoute({
  method: 'post',
  path: '/v1/exports/analyze',
  tags: ['Exports'],
  summary: 'Analyze a WhatsApp text export',
  description: 'Upload a UTF-8 export using the file field, or send its text as JSON.',
  request: {
    body: {
      required: true,
      // These schemas document both formats. The handler validates only the
      // submitted format, since OpenAPIHono applies required validators serially.
      content: {
        'multipart/form-data': {
          schema: { type: 'object', required: ['file'], properties: { file: exportFileOpenApi } },
        },
        'application/json': {
          schema: {
            type: 'object',
            required: ['text'],
            properties: { text: { type: 'string', minLength: 1, maxLength: maxRequestBytes } },
          },
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Message counts and link contributions',
      content: json(
        z.object({
          messageCount: count,
          messagesByAuthor: z.array(z.object({ username: z.string(), count })),
          contributorCount: count,
          linkCount: count,
          contributions: z.array(
            z.object({
              username: z.string(),
              tracks: z.array(z.string()),
            }),
          ),
        }),
      ),
    },
    400: inputErrors[400],
    413: inputErrors[413],
    415: error('Expected multipart/form-data or application/json'),
    422: error('The upload is not a UTF-8 text export'),
  },
});

export const extractTracks = createRoute({
  method: 'post',
  path: '/v1/tracks/extract',
  tags: ['Spotify'],
  summary: 'Extract unique Spotify track IDs from text',
  request: { body: { required: true, content: json(textInput) } },
  responses: {
    200: {
      description: 'Unique track IDs in order of appearance',
      content: json(z.object({ trackIds: z.array(spotifyId) })),
    },
    ...inputErrors,
  },
});

export const rewind = createRoute({
  method: 'get',
  path: '/v1/rewind',
  operationId: 'getRewind',
  tags: ['Messages'],
  summary: "Get a user's yearly chat rewind",
  security: [{ apiBearer: [] }],
  request: {
    query: z.object({
      spotifyId: z.string().trim().min(1).max(255),
      year: z.coerce.number().int().min(2000).max(2100),
      chatId: chatIdSchema.optional(),
      allTime: z.coerce.boolean().optional(),
    }),
  },
  responses: {
    200: {
      description: 'Yearly posting, ranking, artist, genre, and time-of-day statistics',
      content: json(
        z.object({
          year: z.number().int(),
          availableYears: z.array(z.number().int()),
          chatName: z.string(),
          playlistId: spotifyId.nullable(),
          userArtistTrackId: spotifyId.nullable(),
          user: z.object({
            name: z.string(),
            tracks: count,
            posts: count,
            averagePostingTime: z.string(),
            postingPeriod: z.enum(['early bird', 'noon', 'late owl']),
            topGenre: z.string(),
          }),
          rank: z.object({ position: count, totalPosters: count }),
          ladder: z.array(z.object({ name: z.string(), posts: count, tracks: count })),
          topArtists: z.array(
            z.object({
              name: z.string(),
              count,
              imageUrl: z.string().nullable(),
              spotifyUrl: z.string().nullable(),
            }),
          ),
          userArtists: z.array(
            z.object({
              name: z.string(),
              count,
              imageUrl: z.string().nullable(),
              spotifyUrl: z.string().nullable(),
            }),
          ),
          sharedArtistTracks: z.array(
            z.object({
              name: z.string(),
              spotifyUrl: z.string().url(),
              sharedBy: z.string(),
              sharedAt: z.string(),
            }),
          ),
          allTracks: z.array(
            z.object({
              name: z.string(),
              artists: z.array(z.string()),
              imageUrl: z.string().nullable(),
              spotifyUrl: z.string().url(),
              sharedBy: z.string(),
              sharedAt: z.string(),
            }),
          ),
          posting: z.object({ earlyBird: count, noon: count, lateOwl: count }),
          genres: z.array(z.object({ name: z.string(), count })),
          buddy: z.object({ name: z.string(), score: count }).nullable(),
        }),
      ),
    },
    ...inputErrors,
    401: error('Missing or invalid API token'),
    503: error('API token or database schema is not configured'),
  },
});

export const addTracks = createRoute({
  method: 'post',
  path: '/v1/spotify/playlists/{playlistId}/tracks',
  tags: ['Spotify'],
  summary: 'Add missing Spotify tracks to a playlist',
  security: [{ spotifyBearer: [] }],
  request: {
    params: z.object({ playlistId: spotifyId }),
    body: {
      required: true,
      content: json(z.object({ trackIds: z.array(spotifyId).min(1).max(1000) })),
    },
  },
  responses: {
    200: {
      description: 'Number of tracks added',
      content: json(z.object({ added: count })),
    },
    ...inputErrors,
    401: error('Missing or invalid Spotify access token'),
    502: error('Spotify could not complete the request'),
  },
});
