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
  method?: 'POST' | 'PUT';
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

export type PlaylistSyncResult = { added: number; reordered: number };

/** Add missing tracks once, then place the message-order tracks first in the playlist. */
export async function syncPlaylistToTrackOrder(
  playlistId: string,
  ids: readonly string[],
  getAccessToken: SpotifyAccessTokenProvider,
  fetcher: SpotifyFetcher,
): Promise<PlaylistSyncResult> {
  const desired = [...new Set(ids)];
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

  async function readItems() {
    const items: string[] = [];
    for (let offset = 0; ; offset += 50) {
      let response = await request(`?limit=50&offset=${offset}`);
      if (offset === 0 && response.status === 404) {
        await response.body?.cancel();
        endpoint = endpoint.replace(/\/items$/, '/tracks');
        response = await request(`?limit=50&offset=${offset}`);
      }
      if (response.status !== 200) {
        await response.body?.cancel();
        throw new Error(`Could not read the Spotify playlist (HTTP ${response.status}).`);
      }
      const page = (await response.json()) as PlaylistPage;
      for (const entry of page.items) {
        const track = entry.item ?? entry.track;
        items.push(
          track?.linked_from?.id && desired.includes(track.linked_from.id)
            ? track.linked_from.id
            : (track?.id ?? ''),
        );
      }
      if (!page.next) return items;
    }
  }

  let current = await readItems();
  const existing = new Set(current.filter(Boolean));
  const missing = desired.filter((id) => !existing.has(id));
  for (let offset = 0; offset < missing.length; offset += batchSize) {
    const batch = missing.slice(offset, offset + batchSize);
    const response = await request('', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uris: batch.map((id) => `spotify:track:${id}`) }),
    });
    await response.json().catch(() => undefined);
    if (response.status !== 201 && response.status !== 200) {
      throw new Error(`Spotify returned HTTP ${response.status} while adding tracks.`);
    }
    current.push(...batch);
  }

  let snapshotId: string | undefined;
  let reordered = 0;
  for (let target = 0; target < desired.length; target++) {
    const source = current.indexOf(desired[target], target);
    if (source < 0 || source === target) continue;
    const response = await request('', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        range_start: source,
        insert_before: target,
        range_length: 1,
        ...(snapshotId ? { snapshot_id: snapshotId } : {}),
      }),
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error(`Spotify returned HTTP ${response.status} while reordering tracks.`);
    }
    snapshotId = ((await response.json()) as { snapshot_id?: string }).snapshot_id;
    const [moved] = current.splice(source, 1);
    current.splice(target, 0, moved);
    reordered++;
  }
  return { added: missing.length, reordered };
}

/** Read playlist entries without changing Spotify. Empty entries still count toward its size. */
export async function inspectPlaylist(
  playlistId: string,
  ids: readonly string[],
  getAccessToken: SpotifyAccessTokenProvider,
  fetcher: SpotifyFetcher,
) {
  let token = await getAccessToken({ forceRefresh: false });
  let endpoint = `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}/items`;
  const existing = new Set<string>();
  let total = 0;
  for (let offset = 0; ; offset += 50) {
    const send = () =>
      fetcher(`${endpoint}?limit=50&offset=${offset}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(30_000),
        redirect: 'manual',
      });
    let response = await send();
    if (response.status === 401) {
      await response.body?.cancel();
      token = await getAccessToken({ forceRefresh: true });
      response = await send();
    }
    if (offset === 0 && response.status === 404) {
      await response.body?.cancel();
      endpoint = endpoint.replace(/\/items$/, '/tracks');
      response = await send();
    }
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error(`Could not read the Spotify playlist (HTTP ${response.status}).`);
    }
    const page = (await response.json()) as PlaylistPage;
    total += page.items.length;
    for (const entry of page.items) {
      const track = entry.item ?? entry.track;
      if (track?.id) existing.add(track.id);
      if (track?.linked_from?.id) existing.add(track.linked_from.id);
    }
    if (!page.next) break;
  }
  const desired = [...new Set(ids)];
  return {
    total,
    pending: desired.filter((id) => !existing.has(id)).length,
    shared: desired.length,
  };
}
