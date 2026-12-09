const batchSize = 100;

interface Track {
  id?: string;
  linked_from?: { id: string };
}

interface PlaylistPage {
  items: Array<{ item?: Track | null; track?: Track | null }>;
  next: string | null;
}

export type SpotifyAccessTokenProvider = (options: { forceRefresh: boolean }) => Promise<string>;

type RequestOptions = {
  method?: 'POST';
  headers?: Record<string, string>;
  body?: string;
};

type SpotifyResponse = {
  status: number;
  body: { cancel(): Promise<void> } | null;
  json(): Promise<unknown>;
};

export type SpotifyFetcher = (
  url: string,
  options: RequestOptions & { signal: AbortSignal; redirect: 'manual' },
) => Promise<SpotifyResponse>;

export async function addTracksToPlaylist(
  playlistId: string,
  ids: readonly string[],
  getAccessToken: SpotifyAccessTokenProvider,
  fetcher: SpotifyFetcher,
): Promise<number> {
  if (ids.length === 0) return 0;

  let token = await getAccessToken({ forceRefresh: false });

  let endpoint = `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}/items`;
  async function request(query = '', init?: RequestOptions) {
    async function send(accessToken: string) {
      return fetcher(endpoint + query, {
        ...init,
        headers: { Authorization: `Bearer ${accessToken}`, ...init?.headers },
        signal: AbortSignal.timeout(30_000),
        redirect: 'manual',
      });
    }

    let response = await send(token);
    if (response.status === 401) {
      await response.body?.cancel();
      token = await getAccessToken({ forceRefresh: true });
      response = await send(token);
    }
    return response;
  }

  const existing = new Set<string>();
  const pageSize = 50;
  for (let offset = 0; ; offset += pageSize) {
    const query = `?limit=${pageSize}&offset=${offset}`;
    let response = await request(query);
    if (offset === 0 && response.status === 404) {
      await response.body?.cancel();
      endpoint = endpoint.replace(/\/items$/, '/tracks');
      response = await request(query);
    }
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error(`Could not read the Spotify playlist (HTTP ${response.status}).`);
    }
    const page = (await response.json()) as PlaylistPage;
    for (const entry of page.items) {
      const track = entry.item ?? entry.track;
      if (track?.id) existing.add(track.id);
      if (track?.linked_from?.id) existing.add(track.linked_from.id);
    }
    if (!page.next) break;
  }

  const pending = [...new Set(ids)].filter((id) => !existing.has(id));
  let added = 0;
  while (added < pending.length) {
    const uris = pending.slice(added, added + batchSize).map((id) => `spotify:track:${id}`);
    try {
      const response = await request('', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uris }),
      });
      await response.body?.cancel();
      if (response.status !== 201) throw new Error(`Spotify returned HTTP ${response.status}.`);
      added += uris.length;
    } catch (error) {
      throw new Error(
        `Spotify confirmed ${added} of ${pending.length} track additions. ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }
  return added;
}
