import { createCookieSessionStorage } from 'react-router';

const callbackPath = '/auth/google/callback';
const sessionMaxAge = 8 * 60 * 60;
const oauthMaxAge = 10 * 60;

export interface AuthBindings {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  SESSION_SECRET?: string;
  API_TOKEN?: string;
  REWIND_CHAT_ID?: string;
  AUTHORIZED_USERS?: string;
  ADMIN_USERS?: string;
}

export type ReconciliationCandidate = { userId: string; names: string[] };
export type User = {
  googleSubject: string;
  name: string;
  email?: string;
  apiUserId?: string;
  reconciliation?: { candidates: ReconciliationCandidate[] };
};
type LoginState = { state: string; verifier: string; expiresAt: number };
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
      path: '/auth/google',
      maxAge: oauthMaxAge,
    },
  });
}

function sessionSecret(env: AuthBindings) {
  const secret = env.SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : undefined;
}

export function googleConfig(request: Request, env: AuthBindings = {}) {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  const secret = sessionSecret(env);
  if (!clientId || !clientSecret || !env.GOOGLE_REDIRECT_URI || !secret) return undefined;

  let redirect: URL;
  try {
    redirect = new URL(env.GOOGLE_REDIRECT_URI);
  } catch {
    return undefined;
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname);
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

export async function getUser(request: Request, env: AuthBindings = {}): Promise<User | undefined> {
  const secret = sessionSecret(env);
  if (!secret) return undefined;

  const storage = sessionStorage(request, secret);
  const session = await storage.getSession(request.headers.get('Cookie'));
  const expiresAt = session.get('expiresAt');
  const user = session.get('user');
  if (
    typeof expiresAt === 'number' &&
    expiresAt > Date.now() &&
    isAuthorizedUser(user?.email, env.AUTHORIZED_USERS, env.ADMIN_USERS)
  )
    return user;
}

export function isAuthorizedUser(
  email: string | undefined,
  authorizedUsers: string | undefined,
  adminUsers: string | undefined,
) {
  const userLists = [authorizedUsers, adminUsers].filter(
    (users): users is string => users !== undefined,
  );
  if (userLists.length === 0) return true;
  if (!email) return false;

  const normalizedEmail = email.trim().toLowerCase();
  return userLists.some((users) =>
    users
      .split(',')
      .map((user) => user.trim().toLowerCase())
      .some((user) => user === normalizedEmail),
  );
}

export function isAdminUser(email: string | undefined, adminUsers: string | undefined) {
  if (!email || !adminUsers) return false;
  const normalizedEmail = email.trim().toLowerCase();
  return adminUsers
    .split(',')
    .map((user) => user.trim().toLowerCase())
    .some((user) => user === normalizedEmail);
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
