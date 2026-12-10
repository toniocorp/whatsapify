import { Outlet, data, redirect, useLoaderData } from 'react-router';
import type { HeadersFunction, LoaderFunctionArgs, MetaFunction } from 'react-router';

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
    googleSubject: user.googleSubject,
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
  return (
    <main className="relative z-10 min-h-screen">{rewind && <Outlet context={{ rewind }} />}</main>
  );
}
