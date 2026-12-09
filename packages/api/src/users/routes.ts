import type { OpenAPIHono } from '@hono/zod-openapi';
import { createRoute, z } from '@hono/zod-openapi';

import type { WorkerEnv } from '../bindings.js';
import { error, inputErrors, json, userIdSchema } from '../contract.js';
import { messageAuthErrors, requireApiToken } from '../message-auth.js';
import { userService } from './service.js';

const params = z.object({ userId: userIdSchema });
const security = [{ apiBearer: [] }];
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
  app.use('/v1/users/*', requireApiToken);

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
