import type { OpenAPIHono } from '@hono/zod-openapi';
import { createRoute, z } from '@hono/zod-openapi';
import type { ExportMessage } from '@whatsapify/core';
import { ChatExportError, parseChatExport, sanitizeChatExport } from '@whatsapify/core';

import type { WorkerEnv } from '../bindings.js';
import { chatService } from '../chats/service.js';
import { chatIdSchema, error, exportFile, json, maxExportFileBytes } from '../contract.js';
import { messageAuthErrors } from '../message-auth.js';
import { ingestMessages } from './service.js';

export const importPath = '/v1/messages/import';
const count = z.number().int().nonnegative();
const upload = createRoute({
  method: 'post',
  path: importPath,
  tags: ['Messages'],
  summary: 'Import messages from a WhatsApp text export',
  security: [{ apiBearer: [] }],
  request: {
    body: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: z.strictObject({
            file: exportFile,
            chatId: chatIdSchema.describe('Internal chat ID from POST /v1/chats'),
            timeZone: z.string().trim().min(1).max(100).openapi({ example: 'Europe/Brussels' }),
            dateOrder: z.enum(['DMY', 'MDY']).default('DMY'),
            overlap: z.enum(['earlier', 'later']).default('earlier'),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Import completed',
      content: json(
        z.object({ status: z.literal('completed'), inserted: count, duplicates: count }),
      ),
    },
    400: error('Invalid multipart form'),
    404: error('Chat not found'),
    413: error('File exceeds the upload limit'),
    415: error('Expected multipart/form-data'),
    422: error('The text export could not be parsed'),
    ...messageAuthErrors,
  },
});

export function registerImportRoutes(app: OpenAPIHono<WorkerEnv>) {
  app.openapi(upload, async (context) => {
    const { file, chatId, timeZone, dateOrder, overlap } = context.req.valid('form');
    if (file.size > maxExportFileBytes) return context.json({ error: 'File exceeds 2 MiB.' }, 413);

    if (!(await chatService(context.env.DB).get(chatId))) {
      return context.json({ error: 'Chat not found.' }, 404);
    }

    const messages: ExportMessage[] = [];
    try {
      const text = sanitizeChatExport(new Uint8Array(await file.arrayBuffer()));
      for (const message of parseChatExport(text, { timeZone, dateOrder, overlap })) {
        if (message.authorPseudo.length > 256 || message.body.length > 16_000) {
          throw new ChatExportError('A message exceeds the supported author or body length.');
        }
        messages.push(message);
      }
      if (!messages.length)
        throw new ChatExportError('No WhatsApp messages were found in the file.');
    } catch (error) {
      if (!(error instanceof ChatExportError)) throw error;
      return context.json({ error: error.message }, 422);
    }

    const inserted = await ingestMessages(context.env.DB, chatId, messages);
    return context.json(
      { status: 'completed', inserted, duplicates: messages.length - inserted },
      200,
    );
  });
}
