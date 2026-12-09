import type { MiddlewareHandler } from 'hono';
import { bearerAuth } from 'hono/bearer-auth';

import type { WorkerEnv } from './bindings.js';
import { error } from './contract.js';

export const messageAuthErrors = {
  401: error('Missing or invalid API token'),
  503: error('API token or database schema is not configured'),
};

export const requireApiToken: MiddlewareHandler<WorkerEnv> = async (context, next) => {
  context.header('Cache-Control', 'no-store');
  const token = context.env?.API_TOKEN;
  if (!token) return context.json({ error: 'API token is not configured.' }, 503);
  return bearerAuth<WorkerEnv>({
    token,
    noAuthenticationHeader: { message: { error: 'A bearer API token is required.' } },
    invalidAuthenticationHeader: { message: { error: 'Expected Authorization: Bearer <token>.' } },
    invalidToken: { message: { error: 'Invalid API token.' } },
  })(context, next);
};
