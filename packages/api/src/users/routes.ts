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
      content: json(z.array(z.object({
        id: userIdSchema,
        preferredPseudo: z.string().nullable(),
        aliases: z.array(z.string()),
      }))),
    },
    ...messageAuthErrors,
  },
});
const reconcile = createRoute({
  method: 'post',
  path: '/v1/users/reconcile',
  tags: ['Users'],
  summary: 'Link a Google profile to an unambiguous message identity',
  security,
  request: {
    body: {
      required: true,
      content: json(z.strictObject({
        googleSubject: z.string().trim().min(1).max(255),
        firstName: z.string().trim().max(100),
        lastName: z.string().trim().max(100),
      })),
    },
  },
  responses: {
    200: {
      description: 'Reconciliation result',
      content: json(z.object({
        status: z.enum(['linked', 'choose', 'new']),
        userId: userIdSchema,
        candidates: z.array(z.object({ userId: userIdSchema, names: z.array(z.string()) })),
      })),
    },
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

const linkProfile = createRoute({
  method: 'post',
  path: '/v1/users/{userId}/google-profile',
  tags: ['Users'],
  summary: 'Link a Google subject verified by a trusted caller and set the preferred pseudo',
  security,
  request: {
    params,
    body: {
      required: true,
      content: json(
        z.strictObject({
          googleSubject: z.string().trim().min(1).max(255),
          preferredPseudo: z.string().trim().min(1).max(256),
        }),
      ),
    },
  },
  responses: {
    200: {
      description: 'Profile linked',
      content: json(z.object({ id: userIdSchema, preferredPseudo: z.string().nullable() })),
    },
    409: error('User is missing or Google subject conflicts with an existing identity'),
    ...inputErrors,
    ...messageAuthErrors,
  },
});

export function registerUserRoutes(app: OpenAPIHono<WorkerEnv>) {
  app.use('/v1/users', requireApiToken);
  app.use('/v1/users/*', requireApiToken);

  app.openapi(list, async (context) => context.json(await userService(context.env.DB).list(), 200));

  app.openapi(reconcile, async (context) => {
    const result = await userService(context.env.DB).reconcileGoogleProfile(context.req.valid('json'));
    return context.json(result, 200);
  });

  app.openapi(merge, async (context) => {
    const { userId } = context.req.valid('param');
    const { sourceUserId } = context.req.valid('json');
    const merged = await userService(context.env.DB).merge(sourceUserId, userId);
    if (!merged) return context.json({ error: 'Identities cannot be merged.' }, 409);
    return context.body(null, 204);
  });

  app.openapi(linkProfile, async (context) => {
    const { userId } = context.req.valid('param');
    const { googleSubject, preferredPseudo } = context.req.valid('json');
    const profile = await userService(context.env.DB).linkGoogleProfile(
      userId,
      googleSubject,
      preferredPseudo,
    );
    if (!profile)
      return context.json(
        { error: 'User is missing or the Google subject is already linked.' },
        409,
      );
    return context.json(profile, 200);
  });
}
