export interface ApiBinding {
  fetch(input: string, init?: { signal: AbortSignal }): Promise<Response>;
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
