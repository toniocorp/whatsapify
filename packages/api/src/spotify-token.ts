const accessTokenKey = 'spotify:user:access-token';
const refreshTokenKey = 'spotify:user:refresh-token';
const fallbackTokenTtlSeconds = 59 * 60;

type SpotifyTokenEnv = {
  KV: KVNamespace;
  SPOTIFY_CLIENT_ID?: string;
  SPOTIFY_CLIENT_SECRET?: string;
  SPOTIFY_REFRESH_TOKEN?: string;
};

type TokenResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
};

export function spotifyTokenService(env: SpotifyTokenEnv) {
  async function fetchNewToken() {
    if (!env.SPOTIFY_CLIENT_ID || !env.SPOTIFY_CLIENT_SECRET) {
      throw new Error('Spotify client-credentials authentication is not configured.');
    }
    const credentials = btoa(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`);
    const refreshToken = env.SPOTIFY_REFRESH_TOKEN ?? (await env.KV.get(refreshTokenKey));
    const body = refreshToken
      ? new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
        })
      : new URLSearchParams({ grant_type: 'client_credentials' });
    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Spotify token request returned HTTP ${response.status}.`);
    }
    const token = (await response.json()) as TokenResponse;
    if (!token.access_token) throw new Error('Spotify did not return an access token.');
    if (refreshToken) await env.KV.put(refreshTokenKey, token.refresh_token ?? refreshToken);
    const expiresIn =
      typeof token.expires_in === 'number' && Number.isFinite(token.expires_in)
        ? Math.max(1, Math.min(token.expires_in - 60, 59 * 60))
        : fallbackTokenTtlSeconds;
    await env.KV.put(accessTokenKey, token.access_token, { expirationTtl: expiresIn });
    return token.access_token;
  }

  return async function getAccessToken(forceRefresh = false) {
    if (!forceRefresh) {
      const cached = await env.KV.get(accessTokenKey);
      if (cached) return cached;
    }
    return fetchNewToken();
  };
}
