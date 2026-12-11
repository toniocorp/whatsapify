import type { ActionFunctionArgs } from 'react-router';

import { getUser, setUser, spotifyConfig } from '@/lib/auth.server';
import { decryptToken, encryptToken, refreshSpotifyToken } from '@/lib/spotify.server';

export async function action({ request, context }: ActionFunctionArgs) {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers });
  if (request.headers.get('Origin') !== new URL(request.url).origin)
    return new Response(null, { status: 403, headers });
  const user = await getUser(request, context.auth, context.api);
  const config = spotifyConfig(request, context.auth);
  if (!user || !config)
    return Response.json({ error: 'Sign in to Spotify again.' }, { status: 401, headers });
  try {
    const token = await refreshSpotifyToken(
      config,
      await decryptToken(user.refreshToken, config.secret),
    );
    if (token.refresh_token) {
      headers.set(
        'Set-Cookie',
        await setUser(request, config.secret, {
          ...user,
          refreshToken: await encryptToken(token.refresh_token, config.secret),
        }),
      );
    }
    return Response.json(
      { accessToken: token.access_token, expiresIn: token.expires_in },
      { headers },
    );
  } catch {
    return Response.json(
      { error: 'Spotify connection expired. Please sign in again.' },
      { status: 401, headers },
    );
  }
}
