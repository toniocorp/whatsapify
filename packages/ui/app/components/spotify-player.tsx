import { Pause, Play, Volume2 } from 'lucide-react';
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import { GlassButton } from './liquid-glass';

type PlaybackState = {
  paused: boolean;
  track_window: {
    current_track: {
      name: string;
      uri: string;
      artists: { name: string }[];
      album: { images: { url: string }[] };
    };
  };
};
type PlayerEvents = {
  ready: { device_id: string };
  not_ready: { device_id: string };
  player_state_changed: PlaybackState | null;
  initialization_error: { message: string };
  authentication_error: { message: string };
  playback_error: { message: string };
  account_error: { message: string };
  autoplay_failed: undefined;
};
type Player = {
  addListener<Event extends keyof PlayerEvents>(
    event: Event,
    callback: (event: PlayerEvents[Event]) => void,
  ): void;
  connect(): Promise<boolean>;
  disconnect(): void;
  activateElement(): Promise<void>;
  pause(): Promise<void>;
  togglePlay(): Promise<void>;
  setVolume(volume: number): Promise<void>;
};
declare global {
  interface Window {
    Spotify?: {
      Player: new (options: {
        name: string;
        volume: number;
        getOAuthToken: (callback: (token: string) => void) => void;
      }) => Player;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}
let sdkPromise: Promise<void> | undefined;
function loadSdk() {
  if (window.Spotify) return Promise.resolve();
  if (!sdkPromise)
    sdkPromise = new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error('Spotify player took too long to load. Reload to try again.')),
        15000,
      );
      window.onSpotifyWebPlaybackSDKReady = () => {
        clearTimeout(timer);
        resolve();
      };
      const script = document.createElement('script');
      script.src = 'https://sdk.scdn.co/spotify-player.js';
      script.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Could not load the Spotify player.'));
      };
      document.head.appendChild(script);
    }).catch((error) => {
      sdkPromise = undefined;
      throw error;
    });
  return sdkPromise;
}

function spotifyUri(value: string) {
  if (/^spotify:(track|album|playlist):[A-Za-z0-9]{22}$/.test(value)) return value;
  try {
    const url = new URL(value);
    const match = url.pathname.match(
      /^\/(?:intl-[a-z]+\/)?(track|album|playlist)\/([A-Za-z0-9]{22})\/?$/,
    );
    if (url.hostname === 'open.spotify.com' && match) return `spotify:${match[1]}:${match[2]}`;
  } catch {
    /* Invalid selection. */
  }
  return undefined;
}

type PlaybackContext = {
  setCue: (uri: string | null) => void;
  metadata: <T>(path: string, signal: AbortSignal) => Promise<T>;
  play: (uri: string) => Promise<void>;
  ready: boolean;
};
const Context = createContext<PlaybackContext | null>(null);
export function useSpotifyPlayback() {
  const context = useContext(Context);
  if (!context) throw new Error('Spotify playback requires SpotifyPlayerProvider.');
  return context;
}

export function SpotifyPlayerProvider({ children }: { children: ReactNode }) {
  const player = useRef<Player | null>(null);
  const device = useRef<string | null>(null);
  const selection = useRef<AbortController | null>(null);
  const [selectedUri, setSelectedUri] = useState<string>();
  const tokenRequest = useRef<Promise<string> | null>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<PlaybackState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [volume, setVolume] = useState(0.5);
  const [cue, setCue] = useState<string | null>();
  const volumeLevel = useRef(0.5);
  const token = useCallback(() => {
    // Ask the server each time: it rechecks the database access list before issuing a token.
    if (!tokenRequest.current)
      tokenRequest.current = fetch('/api/spotify-token', { method: 'POST' })
        .then(async (response) => {
          const body = (await response.json()) as { error?: string; accessToken?: string };
          if (!response.ok || !body.accessToken)
            throw new Error(body.error || 'Spotify connection failed.');
          return body.accessToken as string;
        })
        .finally(() => {
          tokenRequest.current = null;
        });
    return tokenRequest.current;
  }, []);
  useEffect(() => {
    let disposed = false;
    let instance: Player | undefined;
    loadSdk()
      .then(async () => {
        if (disposed || !window.Spotify) return;
        instance = new window.Spotify.Player({
          name: 'Whatsapify',
          volume: 0.5,
          getOAuthToken: (callback) => {
            void token()
              .then(callback)
              .catch((error) => {
                if (!disposed) setError(error.message);
              });
          },
        });
        player.current = instance;
        instance.addListener('ready', ({ device_id }: { device_id: string }) => {
          if (disposed) return;
          device.current = device_id;
          setReady(true);
          setError('');
        });
        instance.addListener('not_ready', () => {
          if (disposed) return;
          selection.current?.abort();
          setBusy(false);
          device.current = null;
          setReady(false);
        });
        instance.addListener('player_state_changed', (value: PlaybackState | null) => {
          if (!disposed) setState(value);
        });
        for (const event of [
          'initialization_error',
          'authentication_error',
          'playback_error',
        ] as const)
          instance.addListener(event, ({ message }: { message: string }) => {
            if (!disposed) setError(message);
          });
        instance.addListener('account_error', () => {
          if (!disposed) setError('Spotify Premium is required to play music here.');
        });
        instance.addListener('autoplay_failed', () => {
          if (!disposed) setError('Press play to allow audio in this browser.');
        });
        if (!(await instance.connect()) && !disposed)
          setError('Could not connect to Spotify. Reload to try again.');
      })
      .catch((error) => {
        if (!disposed) setError(error.message);
      });
    return () => {
      disposed = true;
      selection.current?.abort();
      instance?.disconnect();
      player.current = null;
      device.current = null;
    };
  }, [token]);

  const metadata = useCallback(
    async <T,>(path: string, signal: AbortSignal): Promise<T> => {
      const accessToken = await token();
      const response = await fetch('https://api.spotify.com/v1/' + path, {
        headers: { Authorization: 'Bearer ' + accessToken },
        signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
      });
      if (!response.ok) throw new Error('Spotify metadata unavailable.');
      return response.json();
    },
    [token],
  );

  const play = useCallback(
    async (value: string, signal?: AbortSignal) => {
      const uri = spotifyUri(value);
      if (!uri) {
        setError('This track is not available on Spotify.');
        return;
      }
      if (!player.current || !device.current) {
        setError('Spotify is not ready yet. Wait for the player to connect.');
        return;
      }
      selection.current?.abort();
      const controller = new AbortController();
      selection.current = controller;
      const requestSignal = signal
        ? AbortSignal.any([signal, controller.signal])
        : controller.signal;
      const deviceId = device.current;
      setSelectedUri(uri);
      setBusy(true);
      setError('');
      try {
        if (!signal) await player.current.activateElement();
        requestSignal.throwIfAborted();
        let accessToken = await token();
        const send = async (path: string, body: object) => {
          requestSignal.throwIfAborted();
          return fetch('https://api.spotify.com/v1/me/player' + path, {
            method: 'PUT',
            signal: requestSignal,
            headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
        };
        const start = () =>
          send(
            '/play?device_id=' + encodeURIComponent(deviceId),
            uri.startsWith('spotify:track:') ? { uris: [uri] } : { context_uri: uri },
          );
        let response = await start();
        if (response.status === 401) {
          accessToken = await token();
          response = await start();
        }
        // The SDK can be ready before Spotify Connect recognizes the browser as active.
        if (response.status === 404) {
          response = await send('', { device_ids: [deviceId], play: false });
          if (response.ok) {
            await new Promise((resolve) => window.setTimeout(resolve, 400));
            response = await start();
          }
        }
        if (!response.ok) {
          const details = await response.json<{ error?: { message?: string } }>().catch(() => null);
          const message = details?.error?.message;
          if (response.status === 401)
            throw new Error('Spotify authorization expired. Sign in again.');
          if (response.status === 429) {
            const seconds = Number(response.headers.get('Retry-After'));
            throw new Error(
              seconds > 0
                ? `Spotify is busy. Try again in ${seconds} seconds.`
                : 'Spotify is busy. Try again shortly.',
            );
          }
          throw new Error(
            typeof message === 'string' && message
              ? `Spotify (${response.status}): ${message}`
              : `Spotify could not play this selection (HTTP ${response.status}).`,
          );
        }
      } catch (error) {
        if (!requestSignal.aborted)
          setError(error instanceof Error ? error.message : 'Playback failed.');
      } finally {
        if (selection.current === controller) setBusy(false);
      }
    },
    [token],
  );
  useEffect(() => {
    const instance = player.current;
    if (!ready || !instance || cue === undefined) return;
    if (cue) {
      const controller = new AbortController();
      void play(cue, controller.signal);
      return () => controller.abort();
    }

    setBusy(false);
    setSelectedUri(undefined);
    setError('');
    let cancelled = false;
    let restored = false;
    let timer: number;
    const start = performance.now();
    const fade = async () => {
      const remaining = Math.max(0, 1 - (performance.now() - start) / 1400);
      try {
        await instance.setVolume(volumeLevel.current * remaining);
      } catch {
        // Some devices only allow hardware volume control.
      }
      if (cancelled) return;
      if (remaining > 0) {
        timer = window.setTimeout(fade, 50);
        return;
      }
      await instance.pause().catch(() => {});
      if (!cancelled) {
        restored = true;
        await instance.setVolume(volumeLevel.current).catch(() => {});
      }
    };
    void fade();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (!restored) void instance.setVolume(volumeLevel.current).catch(() => {});
    };
  }, [ready, cue, play]);

  const control = async (action: () => Promise<void> | undefined) => {
    try {
      setError('');
      await action();
    } catch {
      setError('Spotify playback failed. Please try again.');
    }
  };
  const track = state?.track_window.current_track;
  const retryUri = !track || (error && state?.paused) ? (selectedUri ?? cue) : undefined;
  return (
    <Context.Provider value={{ play, ready, setCue, metadata }}>
      {children}
      <aside
        aria-label="Spotify player"
        className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-2xl border border-white/15 bg-black/85 p-3 text-white shadow-xl backdrop-blur-xl"
      >
        <div className="flex items-center gap-3">
          {track?.album.images[0] && (
            <img src={track.album.images[0].url} alt="" className="size-10 rounded-md" />
          )}
          <div className="min-w-0 flex-1">
            {track ? (
              <a
                href={`https://open.spotify.com/track/${track.uri.split(':')[2]}`}
                target="_blank"
                rel="noreferrer"
                className="block truncate text-sm font-semibold"
              >
                {track.name}
              </a>
            ) : (
              <p className="text-sm font-semibold">Spotify</p>
            )}
            <p className="truncate text-xs text-white/65">
              {busy
                ? 'Starting playback…'
                : track
                  ? track.artists.map((artist) => artist.name).join(', ')
                  : error
                    ? 'Playback unavailable'
                    : ready
                      ? 'Choose a track to play'
                      : 'Connecting to Spotify…'}
            </p>
          </div>
          <GlassButton
            size="sm"
            disabled={!ready || (!track && !retryUri) || busy}
            aria-label={(state?.paused ?? true) ? 'Play' : 'Pause'}
            onClick={() =>
              void control(async () => {
                if (retryUri) return play(retryUri);
                await player.current?.activateElement();
                await player.current?.togglePlay();
              })
            }
          >
            {(state?.paused ?? true) ? <Play className="size-4" /> : <Pause className="size-4" />}
          </GlassButton>
          <label className="hidden items-center gap-2 sm:flex">
            <Volume2 aria-hidden="true" className="size-4" />
            <span className="sr-only">Volume</span>
            <input
              aria-label="Volume"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={volume}
              className="w-16 accent-green-500"
              onChange={(event) => {
                const value = Number(event.target.value);
                volumeLevel.current = value;
                setVolume(value);
                void control(() => player.current?.setVolume(value));
              }}
            />
          </label>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-xs text-amber-200">
            {error}
          </p>
        )}
      </aside>
    </Context.Provider>
  );
}
