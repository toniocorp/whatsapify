import { createRequestHandler } from '@react-router/cloudflare';

import { createHttpApi } from '../app/lib/api.server';
import type { AuthBindings } from '../app/lib/auth.server';
import * as build from '../build/server/index.js';

interface Env extends AuthBindings {
  ASSETS: Fetcher;
  WHATSAPIFY_API_URL?: string;
}

const handleRequest = createRequestHandler<Env>({
  build,
  mode: 'production',
  getLoadContext({ context }) {
    const env = context.cloudflare.env;
    return {
      api: createHttpApi(env.WHATSAPIFY_API_URL ?? 'http://127.0.0.1:8787'),
      auth: env,
    };
  },
});

export default {
  fetch(request, env, ctx) {
    return handleRequest({
      request,
      env,
      functionPath: new URL(request.url).pathname,
      waitUntil: ctx.waitUntil.bind(ctx),
      passThroughOnException: ctx.passThroughOnException.bind(ctx),
      next: async () => new Response('Not found', { status: 404 }),
      params: {},
      data: {},
    });
  },
} satisfies ExportedHandler<Env>;
