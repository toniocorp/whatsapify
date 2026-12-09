export type WorkerEnv = {
  Bindings: {
    KV: KVNamespace;
    DB: D1Database;
    API_TOKEN?: string;
  };
};
