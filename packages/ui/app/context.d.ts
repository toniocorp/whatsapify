import type { ApiBinding } from './lib/api.server';
import type { AuthBindings } from './lib/auth.server';

declare module 'react-router' {
  interface AppLoadContext {
    api: ApiBinding;
    auth: AuthBindings;
  }
}

