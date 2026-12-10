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

export async function authenticateGoogleUser(
  api: ApiBinding,
  input: { googleSubject: string; googleEmail: string; token?: string; userId?: string },
): Promise<{ id: string } | undefined> {
  if (!input.token) throw new Error('API token is not configured.');
  const response = await api.fetch('https://whatsapify-api.internal/v1/users/google-auth', {
    method: 'POST',
    headers: { Authorization: `Bearer ${input.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      googleSubject: input.googleSubject,
      googleEmail: input.googleEmail,
      userId: input.userId,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 403) return undefined;
  if (!response.ok) throw new Error('Google account lookup failed.');
  return response.json<{ id: string }>();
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
