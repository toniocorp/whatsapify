import type { ApiBinding } from './api.server';

export type ManagedUser = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  preferredPseudo: string | null;
  spotifyId: string | null;
  aliases: string[];
  canMerge: boolean;
  messageCount: number;
  messageProfiles: Array<{ chatId: string; chatName: string; pseudo: string }>;
};
export type ManagedChat = {
  id: string;
  name: string;
  whatsappId: string;
  spotifyPlaylistId: string | null;
};
export type PlaylistStatus = {
  shared: number;
  total: number | null;
  pending: number | null;
  checkedAt: string | null;
  error: string | null;
  history: {
    attemptedAt: string;
    succeededAt?: string;
    added?: number;
    reordered?: number;
    error: string | null;
  } | null;
};

export async function adminRequest<T>(
  api: ApiBinding,
  token: string | undefined,
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  if (!token) throw new Error('The administration API is not configured.');
  const multipart = body instanceof FormData;
  const response = await api.fetch('https://whatsapify-api.internal' + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(multipart ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: multipart ? body : JSON.stringify(body) }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    const result = await response.json<{ error?: string }>().catch(() => null);
    throw new Error(result?.error ?? 'The request could not be completed.');
  }
  return response.status === 204 ? (undefined as T) : response.json<T>();
}

export async function adminChats(api: ApiBinding, token: string | undefined) {
  const chats: ManagedChat[] = [];
  let after: string | null = null;
  do {
    const page: { items: ManagedChat[]; nextCursor: string | null } = await adminRequest(
      api,
      token,
      '/v1/chats?limit=100' + (after ? '&after=' + encodeURIComponent(after) : ''),
    );
    chats.push(...page.items);
    after = page.nextCursor;
  } while (after);
  return chats;
}
