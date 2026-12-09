import type { LoaderFunctionArgs } from '@remix-run/cloudflare';
import { redirect } from '@remix-run/cloudflare';

import { googleConfig, startLogin } from '@/lib/auth.server';
import { googleAuthorizationUrl } from '@/lib/google.server';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const config = googleConfig(request, context.auth);
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (!config) return redirect('/?login=unavailable', { headers });

  const { url, state, verifier } = await googleAuthorizationUrl(config);
  headers.set('Set-Cookie', await startLogin(request, config.secret, state, verifier));
  return redirect(url, { headers });
}
