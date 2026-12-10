import type { OpenAPIHono } from '@hono/zod-openapi';
import { createRoute, z } from '@hono/zod-openapi';

import type { WorkerEnv } from '../bindings.js';
import { error, inputErrors, json, userIdSchema } from '../contract.js';
import { messageAuthErrors, requireApiToken } from '../message-auth.js';
import { userService } from './service.js';

const params = z.object({ userId: userIdSchema });
const security = [{ apiBearer: [] }];
const list = createRoute({
  method: 'get',
  path: '/v1/users',
  tags: ['Users'],
  summary: 'List message and Google-linked user identities',
  security,
  responses: {
    200: {
      description: 'Users',
      content: json(
        z.array(
          z.object({
            id: userIdSchema,
            preferredPseudo: z.string().nullable(),
            googleEmail: z.string().nullable(),
            aliases: z.array(z.string()),
            canMerge: z.boolean(),
            messageCount: z.number(),
            messageProfiles: z.array(
              z.object({ chatId: z.string(), chatName: z.string(), pseudo: z.string() }),
            ),
          }),
        ),
      ),
    },
    ...messageAuthErrors,
  },
});
const create = createRoute({
  method: 'post',
  path: '/v1/users',
  tags: ['Users'],
  security,
  summary: 'Create a user and optionally grant Google sign-in access',
  request: {
    body: {
      required: true,
      content: json(
        z.strictObject({
          preferredPseudo: z.string().trim().min(1).max(256),
          googleEmail: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
        }),
      ),
    },
  },
  responses: {
    201: { description: 'Created user', content: json(z.object({ id: userIdSchema })) },
    409: error('Google email is already assigned to another user'),
    ...inputErrors,
    ...messageAuthErrors,
  },
});
const googleAuth = createRoute({
  method: 'post',
  path: '/v1/users/google-auth',
  tags: ['Users'],
  summary: 'Resolve a verified Google email to its configured user (trusted caller only)',
  security,
  request: {
    body: {
      required: true,
      content: json(
        z.strictObject({
          googleEmail: z.string().trim().toLowerCase().email().max(254),
          googleSubject: z.string().trim().min(1).max(255),
          userId: userIdSchema
            .optional()
            .describe('Check an existing session without linking a subject'),
        }),
      ),
    },
  },
  responses: {
    200: { description: 'Authorized user', content: json(z.object({ id: userIdSchema })) },
    403: error('Google account is not configured for a user or conflicts with its linked subject'),
    ...inputErrors,
    ...messageAuthErrors,
  },
});
const patch = createRoute({
  method: 'patch',
  path: '/v1/users/{userId}',
  tags: ['Users'],
  summary: 'Configure the Google email and preferred pseudonym of an existing user',
  security,
  request: {
    params,
    body: {
      required: true,
      content: json(
        z
          .strictObject({
            googleEmail: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
            preferredPseudo: z.string().trim().min(1).max(256).nullable().optional(),
          })
          .refine((value) => Object.keys(value).length > 0, 'Provide at least one field.'),
      ),
    },
  },
  responses: {
    200: {
      description: 'Updated user',
      content: json(
        z.object({
          id: userIdSchema,
          googleEmail: z.string().nullable(),
          preferredPseudo: z.string().nullable(),
        }),
      ),
    },
    404: error('User not found'),
    409: error('Google email is already assigned to another user'),
    ...inputErrors,
    ...messageAuthErrors,
  },
});
const merge = createRoute({
  method: 'post',
  path: '/v1/users/{userId}/merge',
  tags: ['Users'],
  summary: 'Merge a provisional user into the specified user',
  security,
  request: {
    params,
    body: { required: true, content: json(z.strictObject({ sourceUserId: userIdSchema })) },
  },
  responses: {
    204: { description: 'Users merged' },
    409: error('Identities cannot be merged'),
    ...inputErrors,
    ...messageAuthErrors,
  },
});

export function registerUserRoutes(app: OpenAPIHono<WorkerEnv>) {
  app.use('/v1/users', requireApiToken);
  app.use('/v1/users/*', requireApiToken);

  app.openapi(create, async (context) => {
    const profile = await userService(context.env.DB).create(context.req.valid('json'));
    if (!profile)
      return context.json({ error: 'Google email is already assigned to another user.' }, 409);
    return context.json({ id: profile.id }, 201);
  });

  app.openapi(list, async (context) => context.json(await userService(context.env.DB).list(), 200));

  app.openapi(googleAuth, async (context) => {
    const { googleEmail, googleSubject, userId } = context.req.valid('json');
    const profile = await userService(context.env.DB).authenticateGoogle(
      googleEmail,
      googleSubject,
      userId,
    );
    if (!profile) return context.json({ error: 'Google account is not authorized.' }, 403);
    return context.json(profile, 200);
  });

  app.openapi(patch, async (context) => {
    const result = await userService(context.env.DB).patch(
      context.req.valid('param').userId,
      context.req.valid('json'),
    );
    if (result.status === 'missing') return context.json({ error: 'User not found.' }, 404);
    if (result.status === 'conflict')
      return context.json({ error: 'Google email is already assigned to another user.' }, 409);
    return context.json(result.profile, 200);
  });

  app.openapi(merge, async (context) => {
    const { userId } = context.req.valid('param');
    const { sourceUserId } = context.req.valid('json');
    const merged = await userService(context.env.DB).merge(sourceUserId, userId);
    if (!merged) return context.json({ error: 'Identities cannot be merged.' }, 409);
    return context.body(null, 204);
  });
}
