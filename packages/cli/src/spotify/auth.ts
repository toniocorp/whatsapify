import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

import open from 'open';

import { requiredSetting } from '../config.js';
import { exchangeToken } from './tokens.js';

export async function authenticateSpotify(): Promise<void> {
  const redirectUri = requiredSetting('SPOTIFY_REDIRECT_URI');
  const callback = new URL(redirectUri);
  if (callback.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(callback.hostname)) {
    throw new Error('Use an HTTP loopback address (127.0.0.1 or [::1]) for SPOTIFY_REDIRECT_URI.');
  }

  const state = randomBytes(24).toString('hex');
  const authorize = new URL('https://accounts.spotify.com/authorize');
  authorize.search = new URLSearchParams({
    response_type: 'code',
    client_id: requiredSetting('SPOTIFY_CLIENT_ID'),
    scope:
      'playlist-modify-public playlist-modify-private playlist-read-private playlist-read-collaborative',
    redirect_uri: redirectUri,
    state,
  }).toString();
  requiredSetting('SPOTIFY_CLIENT_SECRET');

  await new Promise<void>((resolve, reject) => {
    let handlingCallback = false;
    const server = createServer((request, response) => {
      const target = request.url ?? '';
      const url = new URL(
        target.startsWith('/') ? callback.origin + target : callback.origin + '/',
      );
      if (
        request.method !== 'GET' ||
        !target.startsWith('/') ||
        url.pathname !== callback.pathname
      ) {
        response.writeHead(404).end();
        return;
      }
      if (url.searchParams.get('state') !== state || handlingCallback) {
        response.writeHead(400).end('Invalid or already used authorization state.');
        return;
      }

      handlingCallback = true;
      clearTimeout(timeout);
      const code = url.searchParams.get('code');
      if (!code) {
        response.writeHead(400).end('Spotify authorization was declined or did not return a code.');
        finish(new Error('Spotify authorization did not return a code.'));
        return;
      }

      void exchangeToken({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      })
        .then(() => {
          response.end('Spotify access granted. You can close this window.');
          finish();
        })
        .catch((error: unknown) => {
          response
            .writeHead(502)
            .end('Spotify authorization failed. See the terminal for details.');
          finish(error);
        });
    });

    const timeout = setTimeout(
      () => finish(new Error('Spotify authorization timed out.')),
      5 * 60_000,
    );

    function finish(error?: unknown) {
      clearTimeout(timeout);
      server.close();
      if (error) reject(error);
      else resolve();
    }

    server.once('error', finish);
    server.listen(Number(callback.port || 80), callback.hostname.replace(/^\[|\]$/g, ''), () => {
      console.log(`Open this URL to authorize Spotify:\n${authorize.href}`);
      void open(authorize.href).catch(() => {
        console.log('Could not open a browser automatically. Use the URL above.');
      });
    });
  });
}
