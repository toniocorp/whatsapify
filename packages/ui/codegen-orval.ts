import { defineConfig } from 'orval';

const apiUrl = process.env.WHATSAPIFY_API_URL;
if (!apiUrl) {
  throw new Error('Set WHATSAPIFY_API_URL to the live API base URL before running api:generate.');
}

export default defineConfig({
  whatsapify: {
    input: {
      target: new URL('/openapi.json', apiUrl).href,
    },
    output: {
      target: './app/generated/api.ts',
      client: 'fetch',
      baseUrl: apiUrl,
      clean: true,
      override: {
        fetch: {
          httpClientInjection: 'factory',
        },
      },
    },
  },
});
