import type { OpenAPIHono } from '@hono/zod-openapi';
import { createRoute, z } from '@hono/zod-openapi';

import type { WorkerEnv } from '../bindings.js';
import { error, inputErrors, json, userIdSchema } from '../contract.js';
import { messageAuthErrors, requireApiToken } from '../message-auth.js';
import { userService } from './service.js';

const personName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .transform((value) => value.normalize('NFC').replace(/\s+/gu, ' '));
const names = {
  firstName: personName.nullable().optional(),
  lastName: personName.nullable().optional(),
};
const params = z.object({ userId: userIdSchema });
const security = [{ apiBearer: [] }];
const list = createRoute({
  method: 'get',
  path: '/v1/users',
  tags: ['Users'],
  summary: 'List message and Spotify-linked user identities',
  security,
  responses: {
    200: {
      description: 'Users',
      content: json(
        z.array(
          z.object({
            id: userIdSchema,
            firstName: z.string().nullable(),
            lastName: z.string().nullable(),
            preferredPseudo: z.string().nullable(),
            spotifyId: z.string().nullable(),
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
  summary: 'Create a user and optionally grant Spotify sign-in access',
  request: {
    body: {
      required: true,
      content: json(
        z.strictObject({
          ...names,
          preferredPseudo: z.string().trim().min(1).max(256),
          spotifyId: z.string().trim().min(1).max(255).nullable().optional(),
        }),
      ),
    },
  },
  responses: {
    201: { description: 'Created user', content: json(z.object({ id: userIdSchema })) },
    409: error('Spotify ID is already assigned to another user'),
    ...inputErrors,
    ...messageAuthErrors,
  },
});
const spotifyAuth = createRoute({
  method: 'post',
  path: '/v1/users/spotify-auth',
  tags: ['Users'],
  summary: 'Resolve a verified Spotify ID to its configured user (trusted caller only)',
  security,
  request: {
    body: {
      required: true,
      content: json(
        z.strictObject({
          spotifyId: z.string().trim().min(1).max(255),
          userId: userIdSchema
            .optional()
            .describe('Check an existing session against the current access list'),
        }),
      ),
    },
  },
  responses: {
    200: { description: 'Authorized user', content: json(z.object({ id: userIdSchema })) },
    403: error('Spotify account is not configured for a user'),
    ...inputErrors,
    ...messageAuthErrors,
  },
});
const spotifyLink = createRoute({
  method: 'post',
  path: '/v1/users/spotify-link',
  tags: ['Users'],
  summary: 'Link a verified Spotify account to a unique unlinked name (trusted caller only)',
  security,
  request: {
    body: {
      required: true,
      content: json(
        z.strictObject({
          spotifyIds: z.array(z.string().trim().min(1).max(255)).min(1).max(2),
          firstName: personName,
          lastName: personName,
        }),
      ),
    },
  },
  responses: {
    200: { description: 'Linked user', content: json(z.object({ id: userIdSchema })) },
    403: error('Cannot link this account'),
    ...inputErrors,
    ...messageAuthErrors,
  },
});
const patch = createRoute({
  method: 'patch',
  path: '/v1/users/{userId}',
  tags: ['Users'],
  summary: 'Configure the Spotify ID and preferred pseudonym of an existing user',
  security,
  request: {
    params,
    body: {
      required: true,
      content: json(
        z
          .strictObject({
            spotifyId: z.string().trim().min(1).max(255).nullable().optional(),
            ...names,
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
          spotifyId: z.string().nullable(),
          firstName: z.string().nullable(),
          lastName: z.string().nullable(),
          preferredPseudo: z.string().nullable(),
        }),
      ),
    },
    404: error('User not found'),
    409: error('Spotify ID is already assigned to another user'),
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
      return context.json({ error: 'Spotify ID is already assigned to another user.' }, 409);
    return context.json({ id: profile.id }, 201);
  });

  app.openapi(list, async (context) => context.json(await userService(context.env.DB).list(), 200));

  app.openapi(spotifyAuth, async (context) => {
    const { spotifyId, userId } = context.req.valid('json');
    const profile = await userService(context.env.DB).authenticateSpotify(spotifyId, userId);
    if (!profile) return context.json({ error: 'Spotify account is not authorized.' }, 403);
    return context.json(profile, 200);
  });

  app.openapi(spotifyLink, async (context) => {
    const { spotifyIds, firstName, lastName } = context.req.valid('json');
    const profile = await userService(context.env.DB).linkSpotify(spotifyIds, firstName, lastName);
    if (!profile) return context.json({ error: 'Cannot link this account.' }, 403);
    return context.json(profile, 200);
  });

  app.openapi(patch, async (context) => {
    const result = await userService(context.env.DB).patch(
      context.req.valid('param').userId,
      context.req.valid('json'),
    );
    if (result.status === 'missing') return context.json({ error: 'User not found.' }, 404);
    if (result.status === 'conflict')
      return context.json({ error: 'Spotify ID is already assigned to another user.' }, 409);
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
