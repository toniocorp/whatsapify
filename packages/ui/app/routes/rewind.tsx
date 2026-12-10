import { Outlet, data, redirect, useLoaderData } from 'react-router';
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
  MetaFunction,
} from 'react-router';

import { getRewind } from '@/lib/api.server';
import { mergeGoogleUser } from '@/lib/api.server';
import { getUser } from '@/lib/auth.server';
import { googleConfig, setUser } from '@/lib/auth.server';

import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '../components/liquid-glass';

export const meta: MetaFunction = () => [{ title: 'Rewind · Whatsapify' }];

export const headers: HeadersFunction = ({ loaderHeaders }) => loaderHeaders;

export async function action({ request, context }: ActionFunctionArgs) {
  if (request.method !== 'POST' || request.headers.get('Origin') !== new URL(request.url).origin)
    return new Response(null, { status: 403 });
  const user = await getUser(request, context.auth);
  const candidateId = (await request.formData()).get('candidateId');
  if (
    !user?.apiUserId ||
    typeof candidateId !== 'string' ||
    !user.reconciliation?.candidates.some((candidate) => candidate.userId === candidateId)
  )
    return new Response(null, { status: 400 });
  const merged = await mergeGoogleUser(
    context.api,
    user.apiUserId,
    candidateId,
    context.auth.API_TOKEN,
  );
  if (!merged)
    return new Response('Could not reconcile the selected user.', {
      status: 409,
    });
  const config = googleConfig(request, context.auth);
  if (!config) return new Response(null, { status: 500 });
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  headers.append(
    'Set-Cookie',
    await setUser(request, config.secret, {
      ...user,
      reconciliation: undefined,
    }),
  );
  return redirect('/rewind', { headers });
}

export async function loader({ request, context }: LoaderFunctionArgs) {
  const headers = { 'Cache-Control': 'no-store' };
  const user = await getUser(request, context.auth);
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
    googleSubject: user.googleSubject,
    year,
    token: context.auth.API_TOKEN,
    chatId: context.auth.REWIND_CHAT_ID,
  });
  return data(
    {
      rewind,
      reconciliation: user.reconciliation,
    },
    { headers },
  );
}

export default function Workspace() {
  const { rewind, reconciliation } = useLoaderData<typeof loader>();

  return (
    <>
      <GlassDialog open={Boolean(reconciliation?.candidates.length)}>
        <GlassDialogContent>
          <GlassDialogTitle>Which message profile is yours?</GlassDialogTitle>
          <GlassDialogDescription>
            We found more than one message profile matching your Google name. Choose the one to
            connect to your account.
          </GlassDialogDescription>
          <div className="grid gap-2">
            {reconciliation?.candidates.map((candidate) => (
              <form key={candidate.userId} method="post">
                <input type="hidden" name="candidateId" value={candidate.userId} />
                <GlassDialogClose type="submit" variant="quiet" className="w-full justify-start">
                  {candidate.names.join(' · ')}
                </GlassDialogClose>
              </form>
            ))}
          </div>
          <GlassDialogFooter>
            <GlassDialogClose variant="quiet" disabled>
              Choose a profile to continue
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
      <main className="relative z-10 min-h-screen">
        {rewind && <Outlet context={{ rewind }} />}
      </main>
    </>
  );
}
