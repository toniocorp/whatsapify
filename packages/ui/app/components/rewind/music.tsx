import { Music2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import { type PlaybackCue, useSpotifyPlayback } from '@/components/spotify-player';
import { spotifyPlaylistUrl } from '@/components/spotify-playlist-button';

export const introTrack = 'spotify:track:5UeOAUJxI7X12BMlbQ5Ds5';
export const closingTrack = {
  uri: 'spotify:track:0WQMOSYZwhhiAvxudHE27E',
  positionMs: 50_000,
  fadeInMs: 2_000,
};

// Stages mount when revealed, including when a click advances past a timer.
export function MusicCue({ track }: { track: PlaybackCue | null }) {
  const { setCue } = useSpotifyPlayback();
  useEffect(() => {
    setCue(track);
  }, [track, setCue]);
  return null;
}

export function useArtistTrack(artistUrl: string | null, fallbackId: string | null) {
  const { metadata } = useSpotifyPlayback();
  const id = artistUrl?.match(/^https:\/\/open\.spotify\.com\/artist\/([a-zA-Z0-9]{22})/)?.[1];
  const [ranked, setRanked] = useState<{ artist: string; uri?: string }>();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void metadata<{ tracks: { uri: string }[] }>(`artists/${id}/top-tracks`, controller.signal)
      .then(({ tracks }) => {
        const uri = tracks.find((track) => /^spotify:track:[A-Za-z0-9]{22}$/.test(track.uri))?.uri;
        if (!controller.signal.aborted) setRanked({ artist: id, uri });
      })
      .catch(() => {
        if (!controller.signal.aborted) setRanked({ artist: id });
      });
    return () => controller.abort();
  }, [id, metadata]);
  if (id && ranked?.artist !== id) return null;
  return ranked?.uri ?? (fallbackId ? 'spotify:track:' + fallbackId : null);
}

export function PlaylistVignette({ playlistId }: { playlistId: string | null }) {
  const { metadata } = useSpotifyPlayback();
  const id = playlistId || spotifyPlaylistUrl.split('/').pop();
  const [cover, setCover] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    void metadata<{ url: string }[]>(`playlists/${id}/images`, controller.signal)
      .then((images) => {
        if (!controller.signal.aborted) setCover(images[0]?.url);
      })
      .catch(() => {
        /* Keep the playlist shortcut when artwork is unavailable. */
      });
    return () => controller.abort();
  }, [id, metadata]);
  return (
    <a
      href={`https://open.spotify.com/playlist/${id}`}
      aria-label="Open playlist on Spotify"
      target="_blank"
      rel="noreferrer"
      className="mb-5 grid size-[clamp(6rem,20svh,12rem)] place-items-center overflow-hidden rounded-2xl bg-white/10 shadow-[0_0_0_1px_#ffffff33,0_14px_60px_#5b4bff55] transition-transform hover:scale-105"
    >
      {cover ? (
        <img
          alt=""
          className="size-full object-cover"
          src={cover}
          onError={() => setCover(undefined)}
        />
      ) : (
        <Music2 className="size-10" />
      )}
    </a>
  );
}
