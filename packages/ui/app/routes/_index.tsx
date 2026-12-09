import type { HeadersFunction, LoaderFunctionArgs, MetaFunction } from '@remix-run/cloudflare';
import { json, redirect } from '@remix-run/cloudflare';
import { useLoaderData } from '@remix-run/react';
import { ArrowRight } from 'lucide-react';

import { Brand } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { getUser } from '@/lib/auth.server';

// oxlint-disable-next-line react/only-export-components -- Remix route export
export const meta: MetaFunction = () => [{ title: 'Sign in · Whatsapify' }];

// oxlint-disable-next-line react/only-export-components -- Remix route export
export const headers: HeadersFunction = ({ loaderHeaders }) => loaderHeaders;

// oxlint-disable-next-line react/only-export-components -- Remix route export
export async function loader({ request, context }: LoaderFunctionArgs) {
  const headers = { 'Cache-Control': 'no-store' };
  if (await getUser(request, context.auth)) return redirect('/dashboard', { headers });

  const result = new URL(request.url).searchParams.get('login');
  const loginErrors: Record<string, string> = {
    unavailable: 'Google sign-in is unavailable. Check the Worker configuration.',
    cancelled: 'Google sign-in was cancelled.',
    expired: 'This sign-in attempt expired or could not be matched. Start again in this tab.',
    credentials: 'Google rejected the app credentials. Check the OAuth client ID and secret.',
    failed: 'Google sign-in didn’t complete. Please try again.',
  };
  const error = result && Object.hasOwn(loginErrors, result) ? loginErrors[result] : null;
  return json({ error }, { headers });
}

export default function Landing() {
  const { error } = useLoaderData<typeof loader>();

  return (
    <main className="mx-auto grid min-h-screen max-w-5xl place-items-center px-5 py-12 sm:px-8">
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-7 shadow-sm sm:p-9">
        <Brand />
        <h1 className="mt-8 text-3xl font-semibold tracking-tight">Sign in</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Open your workspace for WhatsApp chats and shared Spotify tracks.
        </p>

        {error && (
          <p role="alert" className="mt-5 text-sm text-red-800">
            {error}
          </p>
        )}
        <form action="/auth/google" method="get" className="mt-7">
          <Button type="submit" className="h-11 w-full justify-between px-4">
            Continue with Google
            <ArrowRight aria-hidden="true" />
          </Button>
        </form>
      </section>
    </main>
  );
}
