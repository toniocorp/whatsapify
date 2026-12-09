import type { ApiBinding } from './lib/api.server';
import type { AuthBindings } from './lib/auth.server';

declare module '@remix-run/cloudflare' {
  interface AppLoadContext {
    api: ApiBinding;
    auth: AuthBindings;
  }
}
