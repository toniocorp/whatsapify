import { createRequestHandler } from '@remix-run/cloudflare';

import type { AuthBindings } from '../app/lib/auth.server';
import * as build from '../build/server/index.js';

interface Env extends AuthBindings {
  API: Fetcher;
}

const handleRequest = createRequestHandler(build, 'production');

export default {
  fetch(request, env) {
    return handleRequest(request, { api: env.API, auth: env });
  },
} satisfies ExportedHandler<Env>;
