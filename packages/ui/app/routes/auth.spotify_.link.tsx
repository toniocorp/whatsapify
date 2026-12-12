import { Form, data, redirect, useActionData, useLoaderData, useNavigation } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';

import { Brand } from '@/components/brand';
import { GlassButton } from '@/components/liquid-glass';
import { Particles } from '@/components/ui/particles';
import { readLink, setUser } from '@/lib/auth.server';

const noStore = { 'Cache-Control': 'no-store' };
export const headers = () => noStore;
export const meta = () => [{ title: 'Link your Spotify account · Whatsapify' }];

export async function loader({ request, context }: LoaderFunctionArgs) {
  const link = await readLink(request, context.auth ?? {});
  if (!link) return redirect('/?login=expired', { headers: noStore });
  return data({ name: link.pending.name }, { headers: noStore });
}

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST' || request.headers.get('Origin') !== new URL(request.url).origin)
    return new Response(null, { status: 403, headers: noStore });
  const link = await readLink(request, context.auth ?? {});
  if (!link) return redirect('/?login=expired', { headers: noStore });
  const { pending, secret, expiredCookie } = link;
  const form = await request.formData();
  const firstName = String(form.get('firstName') ?? '').trim();
  const lastName = String(form.get('lastName') ?? '').trim();
  const failure = (error: string, status: number) => data({ error }, { status, headers: noStore });
  if (!firstName || !lastName || firstName.length > 100 || lastName.length > 100)
    return failure('Enter your first and last name.', 400);
  const token = context.auth?.API_TOKEN;
  const unavailable = () => failure('Couldn’t link your account. Try signing in again.', 503);
  if (!token) return unavailable();
  try {
    const response: Response = await context.api.fetch(
      'https://whatsapify-api.internal/v1/users/spotify-link',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ spotifyIds: pending.spotifyIds, firstName, lastName }),
        signal: AbortSignal.timeout(10000),
      },
    );
    if (response.status === 403)
      return failure(
        'We couldn’t match your account. Check the spelling or contact your administrator.',
        403,
      );
    if (!response.ok) return unavailable();
    const profile = await response.json<{ id: string }>();
    const headers = new Headers(noStore);
    headers.append('Set-Cookie', expiredCookie);
    headers.append(
      'Set-Cookie',
      await setUser(request, secret, {
        name: pending.name,
        refreshToken: pending.refreshToken,
        spotifyId: pending.spotifyIds[0],
        apiUserId: profile.id,
        spotifyAuthorized: true,
      }),
    );
    return redirect('/rewind', { headers });
  } catch {
    return unavailable();
  }
}

export default function LinkSpotify() {
  const { name } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== 'idle';
  const inputStyle =
    'mt-1 block w-full rounded-lg border border-border bg-background/80 px-3 py-2 text-base';
  return (
    <>
      <Particles />
      <main className="relative z-10 mx-auto grid min-h-screen max-w-md place-items-center px-5 py-12">
        <div className="w-full rounded-2xl p-7 shadow-2xl shadow-black/30 backdrop-blur-sm">
          <Brand />
          <h1 className="mt-8 text-3xl font-semibold tracking-tight">Link your account</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            Signed in to Spotify as <strong>{name}</strong>. Enter your name to connect this account
            to your Whatsapify profile. Next time, you’ll sign in with Spotify automatically.
          </p>
          <Form method="post" className="mt-6 grid gap-4 text-sm">
            <label>
              First name
              <input
                className={inputStyle}
                name="firstName"
                autoComplete="given-name"
                maxLength={100}
                required
              />
            </label>
            <label>
              Last name
              <input
                className={inputStyle}
                name="lastName"
                autoComplete="family-name"
                maxLength={100}
                required
              />
            </label>
            {result && <p role="alert">{result.error}</p>}
            <GlassButton type="submit" size="lg" disabled={busy}>
              {busy ? 'Linking…' : 'Link and continue'}
            </GlassButton>
            <a className="text-center underline" href="/auth/spotify">
              Use another Spotify account
            </a>
          </Form>
        </div>
      </main>
    </>
  );
}
