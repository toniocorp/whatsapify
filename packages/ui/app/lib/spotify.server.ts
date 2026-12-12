type SpotifyClient = { clientId: string; clientSecret: string; redirectUri: string };

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

export async function spotifyAuthorizationUrl({ clientId, redirectUri }: SpotifyClient) {
  const state = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const url = new URL('https://accounts.spotify.com/authorize');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'streaming user-read-email user-read-private user-modify-playback-state',
    state,
    code_challenge: base64Url(new Uint8Array(digest)),
    code_challenge_method: 'S256',
  }).toString();
  return { url: url.href, state, verifier };
}

const oauthErrors = new Set([
  'invalid_client',
  'invalid_grant',
  'invalid_request',
  'invalid_token',
  'unauthorized_client',
]);

export class SpotifySignInError extends Error {
  readonly stage: 'token' | 'profile';
  readonly status?: number;
  readonly providerCode?: string;
  constructor(stage: 'token' | 'profile', status?: number, providerCode?: string) {
    super('Spotify sign-in request failed.');
    this.stage = stage;
    this.status = status;
    this.providerCode = providerCode;
  }
}

async function spotifyJson<T>(
  fetcher: typeof fetch,
  url: string,
  options: RequestInit,
  stage: 'token' | 'profile',
): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(url, {
      ...options,
      // The Worker never follows a redirect with credentials attached.
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new SpotifySignInError(stage);
  }

  if (!response.ok) {
    const data = await response.json<{ error?: unknown }>().catch(() => undefined);
    const code = data?.error;
    throw new SpotifySignInError(
      stage,
      response.status,
      typeof code === 'string' && oauthErrors.has(code) ? code : undefined,
    );
  }
  return response.json<T>().catch(() => {
    throw new SpotifySignInError(stage, response.status);
  });
}

export async function fetchSpotifyUser(
  { clientId, clientSecret, redirectUri }: SpotifyClient,
  code: string,
  verifier: string,
  fetcher: typeof fetch,
) {
  const { access_token: accessToken, refresh_token: refreshToken } = await spotifyJson<{
    access_token?: unknown;
    refresh_token?: unknown;
  }>(
    fetcher,
    'https://accounts.spotify.com/api/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }).toString(),
    },
    'token',
  );
  if (typeof accessToken !== 'string' || !accessToken) throw new SpotifySignInError('token', 200);

  const profile = await spotifyJson<{ account_id?: string; id?: string; display_name?: string }>(
    fetcher,
    'https://api.spotify.com/v1/me',
    { headers: { Authorization: 'Bearer ' + accessToken } },
    'profile',
  );
  const spotifyId = profile.account_id ?? profile.id;
  const spotifyIds = [profile.account_id, profile.id].filter(
    (id, index, ids): id is string => typeof id === 'string' && Boolean(id) && ids.indexOf(id) === index,
  );
  if (!spotifyId || !spotifyIds.length || typeof refreshToken !== 'string' || !refreshToken)
    throw new SpotifySignInError('profile');
  return {
    spotifyId,
    spotifyIds,
    name: profile.display_name?.slice(0, 100) || 'Spotify user',
    refreshToken,
  };
}

// Refresh credentials are encrypted before being placed in the signed HttpOnly session.
async function tokenKey(secret: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encryptToken(token: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      await tokenKey(secret),
      new TextEncoder().encode(token),
    ),
  );
  return btoa(String.fromCharCode(...iv, ...encrypted));
}
export async function decryptToken(value: string, secret: string) {
  const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(0, 12) },
      await tokenKey(secret),
      bytes.slice(12),
    ),
  );
}
export async function refreshSpotifyToken(config: SpotifyClient, refreshToken: string) {
  const token = await spotifyJson<{
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  }>(
    fetch,
    'https://accounts.spotify.com/api/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: config.clientId,
        client_secret: config.clientSecret,
      }),
    },
    'token',
  );
  if (!token.access_token) throw new SpotifySignInError('token');
  return token;
}
