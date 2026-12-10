import { fileURLToPath } from "node:url";

import { reactRouter } from "@react-router/dev/vite";
import { cloudflareDevProxy } from "@react-router/dev/vite/cloudflare";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

import type { AuthBindings } from "./app/lib/auth.server";

interface Env extends AuthBindings {
  WHATSAPIFY_API_URL?: string;
}

function createHttpApi(baseUrl: string) {
  const base = new URL(baseUrl);
  return {
    fetch(input: string | URL | Request, init?: RequestInit) {
      const request = input instanceof Request ? input : undefined;
      const source = new URL(request ? request.url : input.toString());
      const target = new URL(`${source.pathname}${source.search}`, base);
      return fetch(target, request && !init ? new Request(target, request) : init);
    },
  };
}

export default defineConfig({
  plugins: [
    cloudflareDevProxy<Env, Record<string, unknown>>({
      getLoadContext({ context }) {
        const env = context.cloudflare.env;
        return {
          api: createHttpApi(env.WHATSAPIFY_API_URL ?? "http://127.0.0.1:8787"),
          auth: env,
        };
      },
    }),
    tailwindcss(),
    reactRouter(),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./app", import.meta.url)) },
  },
  server: {
    port: 8788,
  },
});
