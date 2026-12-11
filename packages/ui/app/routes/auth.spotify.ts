import { redirect } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';

import { spotifyConfig, startLogin } from '@/lib/auth.server';
import { spotifyAuthorizationUrl } from '@/lib/spotify.server';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const config = spotifyConfig(request, context.auth ?? {});
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (!config) return redirect('/?login=unavailable', { headers });

  const { url, state, verifier } = await spotifyAuthorizationUrl(config);
  headers.set('Set-Cookie', await startLogin(request, config.secret, state, verifier));
  return redirect(url, { headers });
}
