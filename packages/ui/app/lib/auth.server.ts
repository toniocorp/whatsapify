import { createCookieSessionStorage } from 'react-router';

import { type ApiBinding, authenticateSpotifyUser } from './api.server';

const callbackPath = '/auth/spotify/callback';
const sessionMaxAge = 8 * 60 * 60;
const oauthMaxAge = 10 * 60;

export interface AuthBindings {
  SPOTIFY_CLIENT_ID?: string;
  SPOTIFY_CLIENT_SECRET?: string;
  SPOTIFY_REDIRECT_URI?: string;
  SESSION_SECRET?: string;
  API_TOKEN?: string;
  REWIND_CHAT_ID?: string;
  ADMIN_USERS?: string;
}

export type User = {
  spotifyId: string;
  name: string;
  refreshToken: string;
  apiUserId: string;
  spotifyAuthorized: true;
};
type PendingLink = Pick<User, 'name' | 'refreshToken'> & { spotifyIds: string[] };
type LoginState = { pending?: PendingLink; state: string; verifier: string; expiresAt: number };
type UserSession = { user: User; expiresAt: number };

function sessionStorage(request: Request, secret: string) {
  const secure = new URL(request.url).protocol === 'https:';
  return createCookieSessionStorage<UserSession>({
    cookie: {
      name: secure ? '__Host-whatsapify_session' : 'whatsapify_session',
      secrets: [secret],
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: sessionMaxAge,
    },
  });
}

function oauthStorage(request: Request, secret: string) {
  const secure = new URL(request.url).protocol === 'https:';
  return createCookieSessionStorage<LoginState>({
    cookie: {
      name: secure ? '__Secure-whatsapify_oauth' : 'whatsapify_oauth',
      secrets: [secret],
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/auth/spotify',
      maxAge: oauthMaxAge,
    },
  });
}

function sessionSecret(env: AuthBindings) {
  const secret = env.SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : undefined;
}

export function spotifyConfig(request: Request, env: AuthBindings = {}) {
  const clientId = env.SPOTIFY_CLIENT_ID;
  const clientSecret = env.SPOTIFY_CLIENT_SECRET;
  const secret = sessionSecret(env);
  if (!clientId || !clientSecret || !env.SPOTIFY_REDIRECT_URI || !secret) return undefined;

  let redirect: URL;
  try {
    redirect = new URL(env.SPOTIFY_REDIRECT_URI);
  } catch {
    return undefined;
  }
  const loopback = ['127.0.0.1', '[::1]'].includes(redirect.hostname);
  if (
    (redirect.protocol !== 'https:' && !(redirect.protocol === 'http:' && loopback)) ||
    redirect.origin !== new URL(request.url).origin ||
    redirect.pathname !== callbackPath ||
    redirect.search ||
    redirect.hash ||
    redirect.username ||
    redirect.password
  )
    return undefined;

  return { clientId, clientSecret, secret, redirectUri: redirect.href };
}

export async function getUser(
  request: Request,
  env: AuthBindings,
  api: ApiBinding,
): Promise<User | undefined> {
  const secret = sessionSecret(env);
  if (!secret) return undefined;

  const storage = sessionStorage(request, secret);
  const session = await storage.getSession(request.headers.get('Cookie'));
  const expiresAt = session.get('expiresAt');
  const user = session.get('user');
  if (
    typeof expiresAt === 'number' &&
    expiresAt > Date.now() &&
    user?.spotifyAuthorized === true &&
    user.spotifyId &&
    user.apiUserId
  ) {
    try {
      const profile = await authenticateSpotifyUser(api, {
        spotifyId: user.spotifyId,
        token: env.API_TOKEN,
        userId: user.apiUserId,
      });
      if (profile?.id === user.apiUserId) return user;
    } catch {
      // Fail closed when the current database authorization cannot be checked.
      return undefined;
    }
  }
}

export function isAdminUser(spotifyId: string | undefined, adminUsers: string | undefined) {
  if (!spotifyId || !adminUsers) return false;
  const normalizedId = spotifyId.trim();
  return adminUsers
    .split(',')
    .map((user) => user.trim())
    .some((user) => user === normalizedId);
}

export async function setUser(request: Request, secret: string, user: User) {
  const storage = sessionStorage(request, secret);
  const session = await storage.getSession();
  session.set('user', user);
  session.set('expiresAt', Date.now() + sessionMaxAge * 1_000);
  return storage.commitSession(session);
}

export async function clearUser(request: Request, env: AuthBindings = {}) {
  const secret = sessionSecret(env);
  if (!secret) return undefined;
  const storage = sessionStorage(request, secret);
  return storage.destroySession(await storage.getSession());
}

export async function startLogin(
  request: Request,
  secret: string,
  state: string,
  verifier: string,
) {
  const storage = oauthStorage(request, secret);
  const session = await storage.getSession();
  session.set('state', state);
  session.set('verifier', verifier);
  session.set('expiresAt', Date.now() + oauthMaxAge * 1_000);
  return storage.commitSession(session);
}

export async function readLogin(request: Request, secret: string) {
  const storage = oauthStorage(request, secret);
  const session = await storage.getSession(request.headers.get('Cookie'));
  const expiresAt = session.get('expiresAt');
  return {
    state:
      typeof expiresAt === 'number' && expiresAt > Date.now() ? session.get('state') : undefined,
    verifier: session.get('verifier'),
    expiredCookie: await storage.destroySession(session),
  };
}

export async function startLink(request: Request, secret: string, pending: PendingLink) {
  const storage = oauthStorage(request, secret);
  const session = await storage.getSession();
  session.set('pending', pending);
  session.set('expiresAt', Date.now() + oauthMaxAge * 1000);
  return storage.commitSession(session);
}

export async function readLink(request: Request, env: AuthBindings) {
  const secret = sessionSecret(env);
  if (!secret) return;
  const storage = oauthStorage(request, secret);
  const session = await storage.getSession(request.headers.get('Cookie'));
  const pending = session.get('pending');
  const expiresAt = session.get('expiresAt');
  if (!pending || typeof expiresAt !== 'number' || expiresAt <= Date.now()) return;
  return { pending, secret, expiredCookie: await storage.destroySession(session) };
}
