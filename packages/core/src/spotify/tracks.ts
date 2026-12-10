export interface SpotifyArtist {
  id: string;
  name: string;
  href: string | null;
  uri: string | null;
  imageUrl: string | null;
  genres: string[];
}

export interface SpotifyTrack {
  id: string;
  name: string;
  album: {
    id: string | null;
    name: string;
    imageUrl: string | null;
  };
  artists: SpotifyArtist[];
  durationMs: number;
  explicit: boolean;
  popularity: number;
  previewUrl: string | null;
  href: string | null;
  uri: string | null;
}

export type SpotifyTrackFetcher = (
  url: string,
  options: { headers: Record<string, string>; signal: AbortSignal; redirect: 'manual' },
) => Promise<Response>;

export class SpotifyRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly retryAfter: number | null = null,
    public readonly reason: string | null = null,
  ) {
    super(`Spotify returned HTTP ${status}.`);
  }
}

export async function fetchSpotifyArtist(
  artistId: string,
  accessToken: string,
  fetcher: SpotifyTrackFetcher = (url, options) => fetch(url, options),
): Promise<SpotifyArtist> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetcher(
      `https://api.spotify.com/v1/artists/${encodeURIComponent(artistId)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(60_000),
        redirect: 'manual',
      },
    );
    if (response.status === 429) {
      const retryAfter = parseRetryAfter(response);
      const body = (await response.json().catch(() => ({}))) as {
        error?: { reason?: string };
      };
      const reason = body.error?.reason ?? null;
      if (reason === 'QUOTA_EXCEEDED' || attempt >= 3) {
        throw new SpotifyRequestError(429, retryAfter, reason);
      }
      await wait((retryAfter ?? 1) * 1000);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new SpotifyRequestError(response.status);
    }
    const data = (await response.json()) as {
      id?: string;
      name?: string;
      href?: string;
      uri?: string;
      images?: Array<{ url?: string }>;
    };
    if (!data.id || !data.name) throw new Error('Spotify returned an incomplete artist.');
    return {
      id: data.id,
      name: data.name,
      href: data.href ?? null,
      uri: data.uri ?? null,
      imageUrl: data.images?.[0]?.url ?? null,
      genres: Array.isArray((data as { genres?: unknown }).genres)
        ? (data as { genres: unknown[] }).genres.filter(
            (genre): genre is string => typeof genre === 'string',
          )
        : [],
    };
  }
}

function parseRetryAfter(response: Response): number | null {
  const value = Number(response.headers.get('Retry-After') ?? NaN);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

const wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function fetchSpotifyTrack(
  trackId: string,
  accessToken: string,
  fetcher: SpotifyTrackFetcher = (url, options) => fetch(url, options),
): Promise<SpotifyTrack> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetcher(
      `https://api.spotify.com/v1/tracks/${encodeURIComponent(trackId)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(30_000),
        redirect: 'manual',
      },
    );
    if (response.status === 429) {
      const retryAfter = parseRetryAfter(response);
      const body = (await response.json().catch(() => ({}))) as { error?: { reason?: string } };
      const reason = body.error?.reason ?? null;
      if (reason === 'QUOTA_EXCEEDED' || attempt >= 3) {
        throw new SpotifyRequestError(429, retryAfter, reason);
      }
      await wait((retryAfter ?? 1) * 1000);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new SpotifyRequestError(response.status);
    }

    const data = (await response.json()) as {
      id?: string;
      name?: string;
      album?: { id?: string; name?: string; images?: Array<{ url?: string }> };
      artists?: Array<{ id?: string; name?: string; href?: string; uri?: string }>;
      duration_ms?: number;
      explicit?: boolean;
      popularity?: number;
      preview_url?: string | null;
      href?: string;
      uri?: string;
    };
    if (!data.id || !data.name || !data.album?.name || !data.artists?.length) {
      throw new Error('Spotify returned an incomplete track.');
    }
    return {
      id: data.id,
      name: data.name,
      album: {
        id: data.album.id ?? null,
        name: data.album.name,
        imageUrl: data.album.images?.[0]?.url ?? null,
      },
      artists: data.artists.map((artist) => ({
        id: artist.id ?? '',
        name: artist.name ?? '',
        href: artist.href ?? null,
        uri: artist.uri ?? null,
        imageUrl: null,
        genres: [],
      })),
      durationMs: data.duration_ms ?? 0,
      explicit: data.explicit ?? false,
      popularity: data.popularity ?? 0,
      previewUrl: data.preview_url ?? null,
      href: data.href ?? null,
      uri: data.uri ?? null,
    };
  }
}
