import type { OpenAPIHono } from '@hono/zod-openapi';
import { createRoute, z } from '@hono/zod-openapi';

import { type WorkerEnv } from '../bindings.js';
import { chatService } from '../chats/service.js';
import { chatIdSchema, error, inputErrors, json, userIdSchema } from '../contract.js';
import { messageAuthErrors, requireApiToken } from '../message-auth.js';
import { messageService } from './service.js';

const sourceId = z.string().min(1).max(256);
const mutableFields = {
  authorId: sourceId.optional().openapi({ deprecated: true }),
  authorPseudo: sourceId.optional(),
  body: z.string().max(16_000),
  sentAt: z.iso.datetime({ offset: true }),
};
const createInput = z
  .strictObject({
    chatId: chatIdSchema,
    sourceMessageId: sourceId,
    ...mutableFields,
    userId: userIdSchema.optional(),
  })
  .refine((value) => !!(value.authorPseudo ?? value.authorId), 'An author pseudo is required');
const message = z.object({
  id: z.number().int().positive(),
  chatId: chatIdSchema,
  sourceMessageId: sourceId,
  userId: userIdSchema,
  authorName: sourceId,
  authorId: sourceId.openapi({ deprecated: true }),
  body: mutableFields.body,
  sentAt: mutableFields.sentAt,
  spotifyTrackIds: z.array(z.string().regex(/^[A-Za-z0-9]{22}$/)),
});
const id = z.coerce.number().int().positive();
const params = z.object({ id });
const base = '/v1/messages';
const itemPath = '/v1/messages/{id}';
const security = [{ apiBearer: [] }];
const aliasConflict = { 409: error('User or author alias conflicts with a stored identity') };
const notFound = { 404: error('Message not found') };
const invalid = { 400: error('Invalid request parameters') };
const messageResponse = {
  description: 'Stored message',
  content: json(message),
};

const create = createRoute({
  method: 'post',
  path: base,
  tags: ['Messages'],
  summary: 'Ingest a message by its chat and source message ID',
  security,
  request: { body: { required: true, content: json(createInput) } },
  responses: {
    200: {
      ...messageResponse,
      description: 'Existing message returned on replay',
    },
    201: { ...messageResponse, description: 'Message created' },
    ...inputErrors,
    ...aliasConflict,
    404: error('Chat not found'),
    ...messageAuthErrors,
  },
});

const list = createRoute({
  method: 'get',
  path: base,
  tags: ['Messages'],
  summary: 'List messages in ingestion order',
  security,
  request: {
    query: z.object({
      chatId: chatIdSchema.optional(),
      after: id.optional(),
      limit: z.coerce.number().int().min(1).max(100).default(25),
    }),
  },
  responses: {
    200: {
      description: 'A page of messages',
      content: json(
        z.object({
          items: z.array(message),
          nextCursor: z.number().int().positive().nullable(),
        }),
      ),
    },
    ...invalid,
    ...messageAuthErrors,
  },
});

const get = createRoute({
  method: 'get',
  path: itemPath,
  tags: ['Messages'],
  summary: 'Get a message by its database ID',
  security,
  request: { params },
  responses: { 200: messageResponse, ...invalid, ...notFound, ...messageAuthErrors },
});

const update = createRoute({
  method: 'patch',
  path: itemPath,
  tags: ['Messages'],
  summary: 'Update message content, author or timestamp',
  security,
  request: {
    params,
    body: {
      required: true,
      content: json(
        z
          .strictObject(mutableFields)
          .partial()
          .refine((fields) => Object.keys(fields).length > 0, 'Provide at least one field'),
      ),
    },
  },
  responses: {
    200: messageResponse,
    ...inputErrors,
    ...aliasConflict,
    ...notFound,
    ...messageAuthErrors,
  },
});

const remove = createRoute({
  method: 'delete',
  path: itemPath,
  tags: ['Messages'],
  summary: 'Delete a message',
  security,
  request: { params },
  responses: {
    204: { description: 'Message deleted' },
    ...invalid,
    ...notFound,
    ...messageAuthErrors,
  },
});

export function registerMessageRoutes(app: OpenAPIHono<WorkerEnv>) {
  app.openAPIRegistry.registerComponent('securitySchemes', 'apiBearer', {
    type: 'http',
    scheme: 'bearer',
    description: 'Worker API token.',
  });

  app.use('/v1/messages/*', requireApiToken);

  app.openapi(create, async (context) => {
    const { authorId, authorPseudo, ...input } = context.req.valid('json');
    if (!(await chatService(context.env.DB).get(input.chatId))) {
      return context.json({ error: 'Chat not found.' }, 404);
    }
    const { created, message } = await messageService(context.env.DB).create({
      ...input,
      authorPseudo: authorPseudo ?? authorId!,
    });
    if (!message)
      return context.json({ error: 'User or author alias conflicts with a stored identity.' }, 409);
    if (!created) return context.json(message, 200);
    context.header('Location', `${base}/${message.id}`);
    return context.json(message, 201);
  });

  app.openapi(list, async (context) => {
    const page = await messageService(context.env.DB).list(context.req.valid('query'));
    return context.json(page, 200);
  });

  app.openapi(get, async (context) => {
    const row = await messageService(context.env.DB).get(context.req.valid('param').id);
    if (!row) return context.json({ error: 'Message not found.' }, 404);
    return context.json(row, 200);
  });

  app.openapi(update, async (context) => {
    const { authorId, authorPseudo, ...changes } = context.req.valid('json');
    const { message, conflict } = await messageService(context.env.DB).update(
      context.req.valid('param').id,
      { ...changes, authorPseudo: authorPseudo ?? authorId },
    );
    if (conflict) return context.json({ error: 'Author alias belongs to a different user.' }, 409);
    if (!message) return context.json({ error: 'Message not found.' }, 404);
    return context.json(message, 200);
  });

  app.openapi(remove, async (context) => {
    const removed = await messageService(context.env.DB).remove(context.req.valid('param').id);
    if (!removed) return context.json({ error: 'Message not found.' }, 404);
    return context.body(null, 204);
  });
}
