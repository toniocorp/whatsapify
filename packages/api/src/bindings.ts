export type WorkerEnv = {
  Bindings: {
    KV: KVNamespace;
    DB: D1Database;
    API_TOKEN?: string;
    SPOTIFY_CLIENT_ID?: string;
    SPOTIFY_CLIENT_SECRET?: string;
    SPOTIFY_REFRESH_TOKEN?: string;
  };
};
