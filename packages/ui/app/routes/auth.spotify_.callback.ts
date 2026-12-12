import { redirect } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';

import { authenticateSpotifyUser } from '@/lib/api.server';
import { readLogin, setUser, spotifyConfig, startLink } from '@/lib/auth.server';
import { fetchSpotifyUser } from '@/lib/spotify.server';
import { SpotifySignInError, encryptToken } from '@/lib/spotify.server';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const config = spotifyConfig(request, context.auth ?? {});
  const headers = new Headers({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  if (!config) return redirect('/?login=unavailable', { headers });

  const { state, verifier, expiredCookie } = await readLogin(request, config.secret);
  headers.append('Set-Cookie', expiredCookie);
  const params = new URL(request.url).searchParams;
  if (!state || !verifier || params.get('state') !== state) {
    console.warn('Spotify sign-in callback rejected: missing, expired or mismatched login state.');
    return redirect('/?login=expired', { headers });
  }
  if (params.get('error') === 'access_denied') return redirect('/?login=cancelled', { headers });
  const code = params.get('code');
  if (!code || params.has('error')) return redirect('/?login=failed', { headers });

  try {
    const user = await fetchSpotifyUser(config, code, verifier, (url, options) =>
      fetch(url, options),
    );
    let profile: Awaited<ReturnType<typeof authenticateSpotifyUser>>;
    let authorizedSpotifyId: string | undefined;
    for (const spotifyId of user.spotifyIds) {
      profile = await authenticateSpotifyUser(context.api, {
        spotifyId,
        token: context.auth?.API_TOKEN,
      });
      if (profile) {
        authorizedSpotifyId = spotifyId;
        break;
      }
    }
    if (!profile) {
      headers.set(
        'Set-Cookie',
        await startLink(request, config.secret, {
          name: user.name,
          spotifyIds: user.spotifyIds,
          refreshToken: await encryptToken(user.refreshToken, config.secret),
        }),
      );
      return redirect('/auth/spotify/link', { headers });
    }
    headers.append(
      'Set-Cookie',
      await setUser(request, config.secret, {
        name: user.name,
        spotifyId: authorizedSpotifyId ?? user.spotifyId,
        apiUserId: profile.id,
        refreshToken: await encryptToken(user.refreshToken, config.secret),
        spotifyAuthorized: true,
      }),
    );
    return redirect('/rewind', { headers });
  } catch (error) {
    if (error instanceof SpotifySignInError) {
      console.warn('Spotify sign-in request failed.', {
        stage: error.stage,
        status: error.status,
        providerCode: error.providerCode,
      });
      const credentials =
        error.providerCode === 'invalid_client' || error.providerCode === 'unauthorized_client';
      return redirect(credentials ? '/?login=credentials' : '/?login=failed', { headers });
    }
    console.warn('Spotify sign-in could not create the session.');
    return redirect('/?login=failed', { headers });
  }
}
