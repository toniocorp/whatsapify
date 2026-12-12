import { Outlet, data, redirect, useLoaderData, useLocation } from 'react-router';
import type { HeadersFunction, LoaderFunctionArgs, MetaFunction } from 'react-router';

import { MusicCue, closingTrack, introTrack } from '@/components/rewind/music';
import { SpotifyPlayerProvider } from '@/components/spotify-player';
import { getRewind } from '@/lib/api.server';
import { getUser } from '@/lib/auth.server';

export const meta: MetaFunction = () => [{ title: 'Rewind · Whatsapify' }];
export const headers: HeadersFunction = ({ loaderHeaders }) => loaderHeaders;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const headers = { 'Cache-Control': 'no-store' };
  const user = await getUser(request, context.auth, context.api);
  if (!user) return redirect('/', { headers });
  // The current year is the default rewind. Any completed year can be opened
  // explicitly through the year query parameter.
  const currentYear = new Date().getUTCFullYear();
  const requestedYear = Number(new URL(request.url).searchParams.get('year'));
  const year =
    Number.isInteger(requestedYear) && requestedYear >= 2000 && requestedYear <= currentYear
      ? requestedYear
      : currentYear;
  const rewind = await getRewind(context.api, {
    spotifyId: user.spotifyId,
    year,
    token: context.auth.API_TOKEN,
    chatId: context.auth.REWIND_CHAT_ID,
  });
  return data(
    {
      rewind,
    },
    { headers },
  );
}

export default function Workspace() {
  const { rewind } = useLoaderData<typeof loader>();
  const panel = useLocation().pathname.split('/').filter(Boolean).pop();
  const track =
    panel === 'intro' || panel === 'contribution'
      ? introTrack
      : panel === 'artist' || panel === 'shared-artist'
        ? null
        : closingTrack;
  return (
    <SpotifyPlayerProvider>
      {rewind && <MusicCue key={panel} track={track} />}
      <main className="relative z-10 min-h-dvh">
        {rewind && <Outlet context={{ rewind }} />}
      </main>
    </SpotifyPlayerProvider>
  );
}
