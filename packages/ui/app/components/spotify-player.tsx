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
import { RangeSlider } from './liquid-glass/controls/RangeSlider';

type PlaybackState = {
  position: number;
  duration: number;
  disallows?: { seeking?: boolean };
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
  seek(positionMs: number): Promise<void>;
  togglePlay(): Promise<void>;
  setVolume(volume: number): Promise<void>;
};
function formatTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function PlaybackTimeline({
  state,
  disabled,
  onSeek,
}: {
  state: PlaybackState;
  disabled: boolean;
  onSeek: (position: number) => void;
}) {
  const [clock, setClock] = useState({ state, position: state.position });
  const [preview, setPreview] = useState<number | null>(null);
  const drag = useRef<{ pointerId: number; position?: number } | null>(null);
  const locked = disabled || state.disallows?.seeking;
  const { duration, paused } = state;

  // SDK updates are intermittent. Advance locally between track and playback events.
  useEffect(() => {
    const start = performance.now();
    if (paused) return;
    const timer = window.setInterval(() => {
      const position = Math.min(duration, state.position + performance.now() - start);
      setClock({ state, position });
      if (position === duration) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [state, duration, paused]);

  const current = preview ?? (clock.state === state ? clock.position : state.position);
  const cancel = () => {
    drag.current = null;
    setPreview(null);
  };
  return (
    <div className="mt-1 grid w-full grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-3 text-xs whitespace-nowrap text-white/70 tabular-nums">
      <span>{formatTime(current)}</span>
      <div
        inert={locked}
        className="w-full min-w-0 inert:opacity-50 [&>[data-theme]]:max-w-none [&>[data-theme]>div:first-child]:sr-only"
        onPointerDownCapture={(event) => {
          if (locked || event.button !== 0 || drag.current) return;
          drag.current = { pointerId: event.pointerId };
          setPreview(current);
        }}
        onPointerUp={(event) => {
          if (drag.current?.pointerId !== event.pointerId) return;
          const { position } = drag.current;
          cancel();
          if (!locked && position !== undefined) onSeek(position);
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
      >
        <RangeSlider
          label="Playback position in seconds"
          theme="dark"
          size="sm"
          color="#1ed760"
          showValue={false}
          min={0}
          max={Math.ceil(duration / 1000)}
          step={1}
          value={Math.floor(current / 1000)}
          onChange={(seconds) => {
            if (locked) return;
            const position = Math.min(duration, seconds * 1000);
            if (drag.current) {
              drag.current.position = position;
              setPreview(position);
            } else onSeek(position);
          }}
        />
      </div>
      <span className="text-right">{formatTime(duration)}</span>
    </div>
  );
}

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

export type PlaybackCue = string | { uri: string; positionMs: number; fadeInMs: number };

function cueUri(cue: PlaybackCue) {
  return spotifyUri(typeof cue === 'string' ? cue : cue.uri);
}

type PlaybackContext = {
  endRewind: () => void;
  setCue: (cue: PlaybackCue | null) => void;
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
  const activeDevice = useRef<string | null>(null);
  const selection = useRef<AbortController | null>(null);
  const [selectedUri, setSelectedUri] = useState<string>();
  const tokenRequest = useRef<Promise<string> | null>(null);
  const connecting = useRef(true);
  const [connection, setConnection] = useState(0);
  const pending = useRef<{ uri: string; retry: boolean } | null>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<PlaybackState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [volume, setVolume] = useState(0.5);
  const [cue, setCue] = useState<PlaybackCue | null>();
  const playingUri = useRef<string | null>(null);
  const gain = useRef(1);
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
    connecting.current = true;
    let disposed = false;
    let instance: Player | undefined;
    const timeout = window.setTimeout(() => {
      if (disposed || device.current) return;
      connecting.current = false;
      pending.current = null;
      setBusy(false);
      setError('Spotify did not connect. Select a track to try again.');
    }, 15000);
    loadSdk()
      .then(async () => {
        if (disposed || !window.Spotify) return;
        instance = new window.Spotify.Player({
          name: 'Whatsapify',
          volume: volumeLevel.current,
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
          window.clearTimeout(timeout);
          connecting.current = false;
          activeDevice.current = null;
          device.current = device_id;
          setReady(true);
          setError('');
        });
        instance.addListener('not_ready', ({ device_id }) => {
          if (disposed || device.current !== device_id) return;
          setState(null);
          selection.current?.abort();
          setBusy(false);
          device.current = null;
          setReady(false);
        });
        instance.addListener('player_state_changed', (value: PlaybackState | null) => {
          if (disposed) return;
          playingUri.current = value && !value.paused ? value.track_window.current_track.uri : null;
          if (!value) activeDevice.current = null;
          setState(value);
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
      window.clearTimeout(timeout);
      selection.current?.abort();
      instance?.disconnect();
      player.current = null;
      device.current = null;
    };
  }, [token, connection]);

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

  const reconnect = useCallback((uri: string) => {
    pending.current = { uri, retry: true };
    connecting.current = true;
    device.current = null;
    setReady(false);
    setState(null);
    setError('');
    setConnection((current) => current + 1);
  }, []);

  const play = useCallback(
    async (value: PlaybackCue, signal?: AbortSignal, retried = false) => {
      const uri = cueUri(value);
      const options = typeof value === 'string' ? undefined : value;
      if (!uri) {
        setError('This track is not available on Spotify.');
        return;
      }
      setSelectedUri(uri);
      if (!player.current || !device.current) {
        if (connecting.current) pending.current = { uri, retry: false };
        else reconnect(uri);
        return;
      }
      pending.current = null;
      selection.current?.abort();
      if (gain.current !== 1) {
        gain.current = 1;
        void player.current.setVolume(volumeLevel.current).catch(() => {});
      }
      const controller = new AbortController();
      selection.current = controller;
      const requestSignal = signal
        ? AbortSignal.any([signal, controller.signal])
        : controller.signal;
      const browserDevice = () => {
        if (!device.current) throw new Error('Spotify disconnected. Try playing again.');
        return device.current;
      };
      const instance = player.current;
      const setGain = async (value: number) => {
        gain.current = value;
        await instance.setVolume(volumeLevel.current * value).catch(() => {});
      };
      setBusy(true);
      setError('');
      try {
        if (!signal && activeDevice.current !== device.current) await instance.activateElement();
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
        const start = async () => {
          requestSignal.throwIfAborted();
          if (options) {
            playingUri.current = null;
            await setGain(0);
          }
          return send(
            '/play?device_id=' + encodeURIComponent(browserDevice()),
            uri.startsWith('spotify:track:')
              ? { uris: [uri], position_ms: options?.positionMs }
              : { context_uri: uri },
          );
        };
        const transfer = async () => {
          const id = browserDevice();
          const result = await send('', { device_ids: [id], play: false });
          if (!result.ok) return result;
          await new Promise((resolve) => window.setTimeout(resolve, 400));
          return start();
        };
        // Claim this browser on first play and after Connect moves playback away.
        // Never omit device_id, which would target the account's active device.
        const needsTransfer = activeDevice.current !== browserDevice();
        const begin = needsTransfer ? transfer : start;
        if (retried) await new Promise((resolve) => window.setTimeout(resolve, 600));
        let response = await begin();
        if (response.status === 401) {
          accessToken = await token();
          response = await begin();
        }
        if (response.status === 404 && !needsTransfer) response = await transfer();
        if (response.status === 404 && needsTransfer) {
          // A newly registered browser may still be propagating to Connect.
          await new Promise((resolve) => window.setTimeout(resolve, 650));
          response = await start();
        }
        requestSignal.throwIfAborted();
        if (response.ok) activeDevice.current = device.current;
        // Transfer also returns 404 for an expired device. Rebuild the SDK once
        // and resume on its next ready event, never on a cached device ID.
        if (response.status === 404 && !retried) {
          reconnect(uri);
          return;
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
        if (options) {
          setBusy(false);
          // The Web API can acknowledge play before the SDK starts audio.
          const deadline = performance.now() + 3000;
          while (playingUri.current !== uri && performance.now() < deadline) {
            requestSignal.throwIfAborted();
            await new Promise((resolve) => window.setTimeout(resolve, 50));
          }
          const started = performance.now();
          while (performance.now() - started < options.fadeInMs) {
            requestSignal.throwIfAborted();
            await setGain(Math.min(1, (performance.now() - started) / options.fadeInMs));
            await new Promise((resolve) => window.setTimeout(resolve, 40));
          }
        }
      } catch (error) {
        if (!requestSignal.aborted)
          setError(error instanceof Error ? error.message : 'Playback failed.');
      } finally {
        if (selection.current === controller) {
          if (options && gain.current !== 1) void setGain(1);
          setBusy(false);
        }
      }
    },
    [token, reconnect],
  );
  useEffect(() => {
    const instance = player.current;
    if (!ready || !instance) return;
    const queued = pending.current;
    pending.current = null;
    // A Rewind stage may have changed while the SDK was reconnecting.
    const next = cue === undefined ? queued?.uri : cue;
    if (next) {
      const controller = new AbortController();
      void play(next, controller.signal, queued?.retry && queued.uri === cueUri(next));
      return () => controller.abort();
    }

    if (cue === undefined) return;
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

  const endRewind = useCallback(() => {
    // Drop automatic cues and pending retries without unregistering the SDK device.
    selection.current?.abort();
    pending.current = null;
    setCue(undefined);
    setSelectedUri(undefined);
    if (playingUri.current) void player.current?.pause().catch(() => {});
  }, []);

  const control = async (action: () => Promise<void> | undefined) => {
    try {
      setError('');
      await action();
    } catch {
      setError('Spotify playback failed. Please try again.');
    }
  };
  const track = state?.track_window.current_track;
  const retryUri = !track || (error && state?.paused) ? (cue ?? selectedUri) : undefined;
  return (
    <Context.Provider value={{ play, ready, setCue, endRewind, metadata }}>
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
          <div className="hidden items-center gap-2 sm:flex">
            <Volume2 aria-hidden="true" className="size-4" />
            <input
              aria-label="Volume"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={volume}
              className="w-16 cursor-pointer accent-green-500"
              onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                volumeLevel.current = value;
                setVolume(value);
                void control(() => player.current?.setVolume(value * gain.current));
              }}
            />
          </div>
        </div>
        {state && state.duration > 0 && (
          <PlaybackTimeline
            key={state.track_window.current_track.uri}
            state={state}
            disabled={!ready || busy}
            onSeek={(position) => {
              const instance = player.current;
              if (!instance) return;
              void control(async () => {
                await instance.seek(position);
                // Keep a newer SDK update if it arrived before seek resolved.
                setState((current) => (current === state ? { ...current, position } : current));
              });
            }}
          />
        )}
        {error && (
          <p role="alert" className="mt-2 text-xs text-amber-200">
            {error}
          </p>
        )}
      </aside>
    </Context.Provider>
  );
}
