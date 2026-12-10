import type { OpenAPIHono } from '@hono/zod-openapi';
import { createRoute, z } from '@hono/zod-openapi';

import type { WorkerEnv } from '../bindings.js';
import { chatIdSchema, error, inputErrors, json, userIdSchema } from '../contract.js';
import { messageAuthErrors, requireApiToken } from '../message-auth.js';
import { playlistStatus, syncChatPlaylists } from '../playlist-sync.js';
import { chatService } from './service.js';

const base = '/v1/chats';
const path = '/v1/chats/{chatId}';
const common = { tags: ['Chats'], security: [{ apiBearer: [] }] };
const params = z.object({ chatId: chatIdSchema });
const name = z.string().trim().min(1).max(256);
const whatsappId = z.string().trim().min(1).max(256);
const spotifyPlaylistId = z
  .string()
  .regex(/^[A-Za-z0-9]{22}$/)
  .nullable();
const input = z.strictObject({ name, whatsappId, spotifyPlaylistId: spotifyPlaylistId.optional() });
const chat = z.object({ id: chatIdSchema, name, whatsappId, spotifyPlaylistId });
const participant = z.object({ userId: userIdSchema, authorName: z.string().nullable() });
const notFound = { 404: error('Chat not found') };
const invalid = { 400: error('Invalid request parameters') };
const whatsappConflict = { 409: error('WhatsApp ID is already registered') };
const chatResponse = { description: 'Stored chat', content: json(chat) };
const limit = z.coerce.number().int().min(1).max(100).default(25);

const create = createRoute({
  ...common,
  method: 'post',
  path: base,
  summary: 'Register a WhatsApp chat',
  request: { body: { required: true, content: json(input) } },
  responses: { 201: chatResponse, ...inputErrors, ...whatsappConflict, ...messageAuthErrors },
});

const list = createRoute({
  ...common,
  method: 'get',
  path: base,
  summary: 'List registered chats',
  request: { query: z.object({ after: chatIdSchema.optional(), limit }) },
  responses: {
    200: {
      description: 'A page of chats',
      content: json(z.object({ items: z.array(chat), nextCursor: chatIdSchema.nullable() })),
    },
    ...invalid,
    ...messageAuthErrors,
  },
});

const get = createRoute({
  ...common,
  method: 'get',
  path,
  summary: 'Get a registered chat',
  request: { params },
  responses: { 200: chatResponse, ...invalid, ...notFound, ...messageAuthErrors },
});

const update = createRoute({
  ...common,
  method: 'patch',
  path,
  summary: 'Update a chat name, WhatsApp ID, or Spotify playlist',
  request: {
    params,
    body: {
      required: true,
      content: json(input.partial().refine((fields) => Object.keys(fields).length > 0)),
    },
  },
  responses: {
    200: chatResponse,
    ...inputErrors,
    ...notFound,
    ...whatsappConflict,
    ...messageAuthErrors,
  },
});

const remove = createRoute({
  ...common,
  method: 'delete',
  path,
  summary: 'Delete an unused chat',
  request: { params },
  responses: {
    204: { description: 'Chat deleted' },
    409: error('Chat contains history'),
    ...invalid,
    ...notFound,
    ...messageAuthErrors,
  },
});

const participants = createRoute({
  ...common,
  method: 'get',
  path: '/v1/chats/{chatId}/participants',
  summary: 'List people who have posted in the chat',
  request: { params, query: z.object({ after: userIdSchema.optional(), limit }) },
  responses: {
    200: {
      description: 'A page of historical participants',
      content: json(z.object({ items: z.array(participant), nextCursor: userIdSchema.nullable() })),
    },
    ...invalid,
    ...notFound,
    ...messageAuthErrors,
  },
});

const playlistInfo = createRoute({
  ...common,
  method: 'get',
  path: '/v1/chats/{chatId}/playlist',
  summary: 'Inspect playlist counts and synchronization history',
  request: { params },
  responses: {
    200: {
      description: 'Live playlist status',
      content: json(
        z.object({
          shared: z.number(),
          total: z.number().nullable(),
          pending: z.number().nullable(),
          checkedAt: z.string().nullable(),
          error: z.string().nullable(),
          history: z
            .object({
              attemptedAt: z.string(),
              succeededAt: z.string().optional(),
              added: z.number().optional(),
              reordered: z.number().optional(),
              error: z.string().nullable(),
            })
            .nullable(),
        }),
      ),
    },
    ...invalid,
    ...notFound,
    ...messageAuthErrors,
  },
});

const playlistSync = createRoute({
  ...common,
  method: 'post',
  path: '/v1/chats/{chatId}/playlist/sync',
  summary: 'Synchronize a chat playlist immediately',
  request: { params },
  responses: {
    200: {
      description: 'Playlist synchronized',
      content: json(
        z.object({
          chatId: chatIdSchema,
          playlistId: z.string(),
          added: z.number().int().nonnegative(),
          reordered: z.number().int().nonnegative(),
        }),
      ),
    },
    409: error('Chat has no Spotify playlist configured'),
    502: error('Spotify could not synchronize the playlist'),
    ...invalid,
    ...notFound,
    ...messageAuthErrors,
  },
});

export function registerChatRoutes(app: OpenAPIHono<WorkerEnv>) {
  app.use('/v1/chats', requireApiToken);
  app.use('/v1/chats/*', requireApiToken);

  app.openapi(create, async (context) => {
    const chat = await chatService(context.env.DB).create(context.req.valid('json'));
    if (!chat) return context.json({ error: 'WhatsApp ID is already registered.' }, 409);
    context.header('Location', base + '/' + chat.id);
    return context.json(chat, 201);
  });
  app.openapi(list, async (context) => {
    const page = await chatService(context.env.DB).list(context.req.valid('query'));
    return context.json(page, 200);
  });
  app.openapi(get, async (context) => {
    const chat = await chatService(context.env.DB).get(context.req.valid('param').chatId);
    if (!chat) return context.json({ error: 'Chat not found.' }, 404);
    return context.json(chat, 200);
  });
  app.openapi(update, async (context) => {
    const { chat, conflict } = await chatService(context.env.DB).update(
      context.req.valid('param').chatId,
      context.req.valid('json'),
    );
    if (conflict) return context.json({ error: 'WhatsApp ID is already registered.' }, 409);
    if (!chat) return context.json({ error: 'Chat not found.' }, 404);
    return context.json(chat, 200);
  });
  app.openapi(remove, async (context) => {
    const result = await chatService(context.env.DB).remove(context.req.valid('param').chatId);
    if (result === 'missing') return context.json({ error: 'Chat not found.' }, 404);
    if (result === 'occupied') return context.json({ error: 'Chat contains history.' }, 409);
    return context.body(null, 204);
  });
  app.openapi(participants, async (context) => {
    const { chatId } = context.req.valid('param');
    const service = chatService(context.env.DB);
    if (!(await service.get(chatId))) return context.json({ error: 'Chat not found.' }, 404);
    return context.json(await service.participants(chatId, context.req.valid('query')), 200);
  });
  app.openapi(playlistInfo, async (context) => {
    const chat = await chatService(context.env.DB).get(context.req.valid('param').chatId);
    if (!chat) return context.json({ error: 'Chat not found.' }, 404);
    return context.json(await playlistStatus(context.env.DB, context.env, chat), 200);
  });
  app.openapi(playlistSync, async (context) => {
    const { chatId } = context.req.valid('param');
    const chat = await chatService(context.env.DB).get(chatId);
    if (!chat) return context.json({ error: 'Chat not found.' }, 404);
    if (!chat.spotifyPlaylistId) {
      return context.json({ error: 'Chat has no Spotify playlist configured.' }, 409);
    }
    const result = (await syncChatPlaylists(context.env.DB, context.env, chatId)).chats[0];
    if (!result || 'error' in result) {
      return context.json(
        { error: result && 'error' in result ? String(result.error) : 'Spotify sync failed.' },
        502,
      );
    }
    return context.json(
      {
        chatId: String(result.chatId),
        playlistId: String(result.playlistId),
        added: Number(result.added),
        reordered: Number(result.reordered),
      },
      200,
    );
  });
}
