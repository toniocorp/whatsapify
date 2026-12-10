import { redirect } from 'react-router';
import type { ActionFunctionArgs } from 'react-router';

import { clearUser } from '@/lib/auth.server';

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST')
    return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  if (request.headers.get('Origin') !== new URL(request.url).origin) {
    return new Response(null, { status: 403 });
  }

  const headers = new Headers({ 'Cache-Control': 'no-store' });
  const cookie = await clearUser(request, context.auth ?? {});
  if (cookie) headers.set('Set-Cookie', cookie);
  return redirect('/', { headers });
}
