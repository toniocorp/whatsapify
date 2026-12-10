type MusicBrainzSearchResponse = {
  artists?: Array<{ id?: unknown; name?: unknown }>;
};

type MusicBrainzArtistResponse = {
  genres?: Array<{ name?: unknown }>;
};

const musicBrainzBaseUrl = 'https://musicbrainz.org/ws/2';
const musicBrainzUserAgent = 'Whatsapify/1.0 (https://github.com/toniocorp/whatsapify)';
const musicBrainzRequestIntervalMs = 1_000;
let musicBrainzQueue = Promise.resolve();
let musicBrainzNextAllowedAt = 0;

async function musicBrainzFetch(path: string): Promise<Response> {
  const request = musicBrainzQueue.then(async () => {
    const delay = Math.max(0, musicBrainzNextAllowedAt - Date.now());
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const response = await fetch(`${musicBrainzBaseUrl}${path}`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': musicBrainzUserAgent,
      },
      signal: AbortSignal.timeout(30_000),
    });
    musicBrainzNextAllowedAt = Date.now() + musicBrainzRequestIntervalMs;
    return response;
  });
  musicBrainzQueue = request.then(
    () => undefined,
    () => undefined,
  );
  return request;
}

export async function fetchMusicBrainzGenres(artistName: string): Promise<string[]> {
  const search = new URLSearchParams({
    query: `artist:"${artistName}"`,
    fmt: 'json',
    limit: '5',
  });
  const searchResponse = await musicBrainzFetch(`/artist?${search}`);
  if (!searchResponse.ok) return [];
  const searchData = (await searchResponse.json()) as MusicBrainzSearchResponse;
  const normalizedName = artistName.trim().toLocaleLowerCase();
  const match = searchData.artists?.find(
    (artist) =>
      typeof artist.id === 'string' &&
      typeof artist.name === 'string' &&
      artist.name.trim().toLocaleLowerCase() === normalizedName,
  );
  if (!match || typeof match.id !== 'string') return [];

  const artistResponse = await musicBrainzFetch(
    `/artist/${encodeURIComponent(match.id)}?inc=genres&fmt=json`,
  );
  if (!artistResponse.ok) return [];
  const artistData = (await artistResponse.json()) as MusicBrainzArtistResponse;
  return [
    ...new Set(
      (artistData.genres ?? [])
        .map((genre) => (typeof genre.name === 'string' ? genre.name.trim() : ''))
        .filter(Boolean),
    ),
  ];
}
