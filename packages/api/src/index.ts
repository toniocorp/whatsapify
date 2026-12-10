import { OpenAPIHono } from '@hono/zod-openapi';
import { Scalar } from '@scalar/hono-api-reference';
import {
  addTracksToPlaylist,
  analyzeChatExport,
  extractSpotifyTrackIds,
  sanitizeChatExport,
  summarizeContributions,
} from '@whatsapify/core';
import { ChatExportError } from '@whatsapify/core';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';

import { type WorkerEnv } from './bindings.js';
import { registerChatRoutes } from './chats/routes.js';
import {
  addTracks,
  analyze,
  exportFile,
  extractTracks,
  health,
  maxExportFileBytes,
  maxRequestBytes,
  rewind,
  textInput,
} from './contract.js';
import { importPath, registerImportRoutes } from './imports/routes.js';
import { requireApiToken } from './message-auth.js';
import { registerMessageRoutes } from './messages/routes.js';
import { syncChatPlaylists } from './playlist-sync.js';
import { rewindService } from './rewind/service.js';
import { spotifyTokenService } from './spotify-token.js';
import { registerTrackRoutes } from './tracks/routes.js';
import { trackService } from './tracks/service.js';
import { registerUserRoutes } from './users/routes.js';

class SpotifyAuthenticationError extends Error {}

const app = new OpenAPIHono<WorkerEnv>({
  defaultHook(result, context) {
    if (!result.success) {
      return context.json({ error: 'Request did not match the route schema.' }, 400);
    }
  },
});

app.use('/v1/*', async (context, next) => {
  if (context.req.method === 'POST' || context.req.method === 'PATCH') {
    const mediaType = context.req.header('Content-Type')?.split(';', 1)[0].trim().toLowerCase();
    const bodylessAction = context.req.path.endsWith('/playlist/sync');
    if (!mediaType && bodylessAction) {
      await next();
      return;
    }
    const expected =
      context.req.path === importPath
        ? ['multipart/form-data']
        : context.req.path === analyze.path
          ? ['multipart/form-data', 'application/json']
          : ['application/json'];
    if (!mediaType || !expected.includes(mediaType)) {
      return context.json({ error: 'Expected ' + expected.join(' or ') + '.' }, 415);
    }
  }
  await next();
});

app.use(
  '/v1/*',
  bodyLimit({
    maxSize: maxRequestBytes,
    onError: (context) => context.json({ error: 'Request exceeds 5 MiB.' }, 413),
  }),
);

function isMissingD1Schema(error: Error): boolean {
  const pattern =
    /no such (?:table: (?:main\.)?(?:chats|chat_participants|messages|users|user_aliases|message_reactions|artists|tracks|track_artists)|column: (?:messages|users|tracks|artists)\.[a-z_]+)\b/i;
  for (let cause: unknown = error; cause instanceof Error; cause = cause.cause) {
    if (pattern.test(cause.message)) return true;
  }
  return false;
}

app.onError((error, context) => {
  if (error instanceof HTTPException) {
    if (error.res) return error.getResponse();
    if (error.status === 400) return context.json({ error: 'Invalid request body.' }, 400);
  }
  if (error instanceof Error && /Spotify access token is not configured/.test(error.message)) {
    return context.json({ error: 'Spotify access token is not configured.' }, 503);
  }
  if (isMissingD1Schema(error)) {
    return context.json(
      { error: 'The D1 schema is missing or outdated. Apply the database migrations.' },
      503,
    );
  }
  return context.json({ error: 'Internal server error.' }, 500);
});

app.openapi(health, (context) => context.json({ status: 'ok' }, 200));

app.openapi(analyze, async (context) => {
  let text: string;
  try {
    if (context.req.header('Content-Type')?.toLowerCase().startsWith('multipart/form-data')) {
      const fields = (await context.req.formData()).getAll('file');
      const file = exportFile.safeParse(fields[0]);
      if (fields.length !== 1 || !file.success) {
        return context.json({ error: 'Attach one export using the file field.' }, 400);
      }
      if (file.data.size > maxExportFileBytes) {
        return context.json({ error: 'File exceeds 2 MiB.' }, 413);
      }
      text = sanitizeChatExport(new Uint8Array(await file.data.arrayBuffer()));
    } else {
      const input = textInput.safeParse(await context.req.json<unknown>());
      if (!input.success) return context.json({ error: 'Provide a non-empty text field.' }, 400);
      text = input.data.text;
    }
  } catch (error) {
    if (error instanceof ChatExportError) return context.json({ error: error.message }, 422);
    return context.json({ error: 'Invalid request body.' }, 400);
  }
  const analysis = analyzeChatExport(text);
  return context.json(
    {
      ...analysis,
      ...summarizeContributions(analysis.contributions),
    },
    200,
  );
});

app.openapi(extractTracks, (context) => {
  const { text } = context.req.valid('json');
  return context.json({ trackIds: extractSpotifyTrackIds(text) }, 200);
});

app.use('/v1/rewind', requireApiToken);
app.openapi(rewind, async (context) => {
  return context.json(await rewindService(context.env.DB).get(context.req.valid('query')), 200);
});

app.openapi(addTracks, async (context) => {
  const token = context.req.header('Authorization')?.match(/^Bearer ([A-Za-z0-9._~+/-]+=*)$/i)?.[1];
  if (!token) {
    context.header('WWW-Authenticate', 'Bearer');
    return context.json({ error: 'A Spotify bearer token is required.' }, 401);
  }

  const { playlistId } = context.req.valid('param');
  const { trackIds } = context.req.valid('json');
  try {
    const added = await addTracksToPlaylist(
      playlistId,
      trackIds,
      async ({ forceRefresh }) => {
        if (forceRefresh) throw new SpotifyAuthenticationError();
        return token;
      },
      (url, options) => fetch(url, options),
    );
    return context.json({ added }, 200);
  } catch (error) {
    if (
      error instanceof SpotifyAuthenticationError ||
      (error instanceof Error && error.cause instanceof SpotifyAuthenticationError)
    ) {
      context.header('WWW-Authenticate', 'Bearer error="invalid_token"');
      return context.json({ error: 'Spotify rejected the access token.' }, 401);
    }
    return context.json({ error: 'Spotify could not complete the playlist update.' }, 502);
  }
});

app.openAPIRegistry.registerComponent('securitySchemes', 'spotifyBearer', {
  type: 'http',
  scheme: 'bearer',
  description: 'Spotify OAuth access token with permission to modify the target playlist.',
});

registerChatRoutes(app);
registerMessageRoutes(app);
registerImportRoutes(app);
registerUserRoutes(app);
registerTrackRoutes(app);

app.doc('/openapi.json', {
  openapi: '3.0.3',
  info: { title: 'Whatsapify API', version: '1.0.0' },
  tags: ['Health', 'Exports', 'Chats', 'Messages', 'Users', 'Spotify'].map((name) => ({ name })),
});

app.get('/docs', Scalar({ url: '/openapi.json', pageTitle: 'Whatsapify API' }));

const syncLockKey = 'spotify:sync:lock';
const syncResultKey = 'spotify:sync:last-result';
const playlistSyncResultKey = 'spotify:playlist-sync:last-result';

async function runSpotifySync(env: WorkerEnv['Bindings']) {
  const runId = crypto.randomUUID();
  if (await env.KV.get(syncLockKey)) return { skipped: true as const };
  await env.KV.put(syncLockKey, runId, { expirationTtl: 10 * 60 });

  const startedAt = new Date().toISOString();
  try {
    const service = trackService(env.DB, spotifyTokenService(env), env.KV);
    const trackSync = await service.syncAll(undefined, 25);
    const genres = await service.syncGenres(undefined, 25);
    const result = {
      startedAt,
      finishedAt: new Date().toISOString(),
      tracks: {
        synced: trackSync.synced,
        failed: trackSync.failed,
        remaining: trackSync.remaining,
      },
      genres,
    };
    await env.KV.put(syncResultKey, JSON.stringify({ lastRunAt: result.finishedAt, result }), {
      expirationTtl: 7 * 24 * 60 * 60,
    });
    return result;
  } catch (error) {
    const result = {
      startedAt,
      finishedAt: new Date().toISOString(),
      error: error instanceof Error ? error.message : String(error),
    };
    await env.KV.put(syncResultKey, JSON.stringify({ lastRunAt: result.finishedAt, result }), {
      expirationTtl: 7 * 24 * 60 * 60,
    });
    console.error('Scheduled Spotify sync failed.', result);
    return result;
  } finally {
    await env.KV.delete(syncLockKey);
  }
}

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: WorkerEnv['Bindings']) {
    if (controller.cron === '0 0,12 * * *') {
      const runId = crypto.randomUUID();
      if (await env.KV.get('spotify:playlist-sync:lock')) return;
      await env.KV.put('spotify:playlist-sync:lock', runId, { expirationTtl: 30 * 60 });
      try {
        const result = await syncChatPlaylists(env.DB, env);
        await env.KV.put(
          playlistSyncResultKey,
          JSON.stringify({ lastRunAt: new Date().toISOString(), result }),
          {
            expirationTtl: 7 * 24 * 60 * 60,
          },
        );
      } finally {
        await env.KV.delete('spotify:playlist-sync:lock');
      }
      return;
    }
    await runSpotifySync(env);
  },
} satisfies ExportedHandler<WorkerEnv['Bindings']>;
