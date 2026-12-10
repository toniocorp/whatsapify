import { type GetRewind200, getWhatsapifyAPI } from '@/generated/api';

export interface ApiBinding {
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
}

export function createHttpApi(baseUrl: string): ApiBinding {
  const base = new URL(baseUrl);
  return {
    fetch(input, init) {
      const request = input instanceof Request ? input : undefined;
      const source = new URL(request ? request.url : input.toString());
      const target = new URL(`${source.pathname}${source.search}`, base);
      return fetch(target, request && !init ? new Request(target, request) : init);
    },
  };
}

export async function checkApi(api: ApiBinding): Promise<boolean> {
  try {
    const response = await api.fetch('https://whatsapify-api.internal/health', {
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) return false;
    const health = await response.json<{ status?: string }>();
    return health.status === 'ok';
  } catch {
    return false;
  }
}

export type Rewind = GetRewind200;

export type Reconciliation = {
  status: 'linked' | 'choose' | 'new';
  userId: string;
  candidates: Array<{ userId: string; names: string[] }>;
};

export async function reconcileGoogleUser(
  api: ApiBinding,
  input: { googleSubject: string; firstName: string; lastName: string; token?: string },
): Promise<Reconciliation | undefined> {
  if (!input.token) return undefined;
  try {
    const response = await api.fetch('https://whatsapify-api.internal/v1/users/reconcile', {
      method: 'POST',
      headers: { Authorization: `Bearer ${input.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        googleSubject: input.googleSubject,
        firstName: input.firstName,
        lastName: input.lastName,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok ? response.json<Reconciliation>() : undefined;
  } catch {
    return undefined;
  }
}

export async function mergeGoogleUser(
  api: ApiBinding,
  targetUserId: string,
  sourceUserId: string,
  token?: string,
) {
  if (!token) return false;
  try {
    const response = await api.fetch(
      `https://whatsapify-api.internal/v1/users/${targetUserId}/merge`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceUserId }),
      },
    );
    return response.status === 204;
  } catch {
    return false;
  }
}

export async function getRewind(
  api: ApiBinding,
  options: {
    googleSubject: string;
    year: number;
    token?: string;
    chatId?: string;
    allTime?: boolean;
  },
): Promise<Rewind | undefined> {
  if (!options.token) return undefined;
  try {
    const client = getWhatsapifyAPI((input, init) =>
      api.fetch(input instanceof URL ? input.href : input, init),
    );
    const response = await client.getRewind(
      {
        googleSubject: options.googleSubject,
        year: options.year,
        chatId: options.chatId,
        allTime: options.allTime,
      },
      {
        headers: { Authorization: `Bearer ${options.token}` },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (response.status !== 200) {
      console.error('Whatsapify rewind request failed.', {
        status: response.status,
        data: response.data,
      });
      return undefined;
    }
    return response.data;
  } catch (error) {
    console.error('Whatsapify rewind request could not be completed.', {
      error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
}
