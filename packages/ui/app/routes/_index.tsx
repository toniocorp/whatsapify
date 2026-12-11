import { ArrowRight } from 'lucide-react';
import { data, redirect, useLoaderData } from 'react-router';
import type { HeadersFunction, LoaderFunctionArgs, MetaFunction } from 'react-router';

import { Brand } from '@/components/brand';
import { Particles } from '@/components/ui/particles';
import { getUser } from '@/lib/auth.server';

import { GlassButton } from '../components/liquid-glass';

export const meta: MetaFunction = () => [{ title: 'Sign in · Whatsapify' }];

export const headers: HeadersFunction = ({ loaderHeaders }) => loaderHeaders;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const headers = { 'Cache-Control': 'no-store' };
  if (await getUser(request, context.auth ?? {}, context.api))
    return redirect('/rewind', { headers });

  const result = new URL(request.url).searchParams.get('login');
  const loginErrors: Record<string, string> = {
    unavailable: 'Spotify sign-in is unavailable. Check the Worker configuration.',
    cancelled: 'Spotify sign-in was cancelled.',
    expired: 'This sign-in attempt expired or could not be matched. Start again in this tab.',
    credentials: 'Spotify rejected the app credentials. Check the OAuth client ID and secret.',
    unauthorized: 'This Spotify account is not authorized to access Whatsapify.',
    failed: 'Spotify sign-in didn’t complete. Please try again.',
  };
  const error = result && Object.hasOwn(loginErrors, result) ? loginErrors[result] : null;
  return data({ error }, { headers });
}

export default function Landing() {
  const { error } = useLoaderData<typeof loader>();

  return (
    <>
      <Particles />
      <main className="relative z-10 mx-auto grid min-h-screen max-w-5xl place-items-center overflow-hidden px-5 py-12 sm:px-8">
        <div className="text-foreground relative w-full max-w-md rounded-2xl p-7 shadow-2xl shadow-black/30 backdrop-blur-sm sm:p-9">
          <Brand />
          <h1 className="mt-8 text-3xl font-semibold tracking-tight">Sign in</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            Open your workspace for WhatsApp chats and shared Spotify tracks.
          </p>

          {error && (
            <p role="alert" className="mt-5 text-sm text-red-800">
              {error}
            </p>
          )}
          <form action="/auth/spotify" method="get" className="mt-7">
            <GlassButton
              type="submit"
              size="lg"
              material="tinted"
              className="bg-primary text-primary-foreground w-full justify-between"
              icon={<ArrowRight aria-hidden="true" />}
            >
              Continue with Spotify
            </GlassButton>
          </form>
        </div>
      </main>
    </>
  );
}
