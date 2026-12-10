type GoogleClient = { clientId: string; clientSecret: string; redirectUri: string };

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

export async function googleAuthorizationUrl({ clientId, redirectUri }: GoogleClient) {
  const state = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid profile email',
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

export class GoogleSignInError extends Error {
  constructor(
    readonly stage: 'token' | 'profile',
    readonly status?: number,
    readonly providerCode?: string,
  ) {
    super('Google sign-in request failed.');
  }
}

async function googleJson<T>(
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
    throw new GoogleSignInError(stage);
  }

  if (!response.ok) {
    const data = await response.json<{ error?: unknown }>().catch(() => undefined);
    const code = data?.error;
    throw new GoogleSignInError(
      stage,
      response.status,
      typeof code === 'string' && oauthErrors.has(code) ? code : undefined,
    );
  }
  return response.json<T>().catch(() => {
    throw new GoogleSignInError(stage, response.status);
  });
}

export async function fetchGoogleUser(
  { clientId, clientSecret, redirectUri }: GoogleClient,
  code: string,
  verifier: string,
  fetcher: typeof fetch,
) {
  const { access_token: accessToken } = await googleJson<{ access_token?: unknown }>(
    fetcher,
    'https://oauth2.googleapis.com/token',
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
  if (typeof accessToken !== 'string' || !accessToken) throw new GoogleSignInError('token', 200);

  const {
    sub,
    name,
    given_name: givenName,
    family_name: familyName,
    email,
    email_verified: emailVerified,
  } = await googleJson<{
    sub?: unknown;
    name?: unknown;
    given_name?: unknown;
    family_name?: unknown;
    email?: unknown;
    email_verified?: unknown;
  }>(
    fetcher,
    'https://openidconnect.googleapis.com/v1/userinfo',
    { headers: { Authorization: 'Bearer ' + accessToken } },
    'profile',
  );
  if (typeof sub !== 'string' || !sub) throw new GoogleSignInError('profile', 200);

  return {
    googleSubject: sub,
    name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 100) : 'Google user',
    givenName: typeof givenName === 'string' ? givenName.trim().slice(0, 100) : '',
    familyName: typeof familyName === 'string' ? familyName.trim().slice(0, 100) : '',
    email:
      emailVerified === true && typeof email === 'string' && email.trim()
        ? email.trim().toLowerCase()
        : undefined,
  };
}
