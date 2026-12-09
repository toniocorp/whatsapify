import type { HeadersFunction, LoaderFunctionArgs, MetaFunction } from '@remix-run/cloudflare';
import { json, redirect } from '@remix-run/cloudflare';
import { useLoaderData, useRevalidator } from '@remix-run/react';
import { Radio, RefreshCw } from 'lucide-react';

import { Brand } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { checkApi } from '@/lib/api.server';
import { getUser } from '@/lib/auth.server';

// oxlint-disable-next-line react/only-export-components -- Remix route export
export const meta: MetaFunction = () => [{ title: 'Dashboard · Whatsapify' }];

// oxlint-disable-next-line react/only-export-components -- Remix route export
export const headers: HeadersFunction = ({ loaderHeaders }) => loaderHeaders;

// oxlint-disable-next-line react/only-export-components -- Remix route export
export async function loader({ request, context }: LoaderFunctionArgs) {
  const headers = { 'Cache-Control': 'no-store' };
  const user = await getUser(request, context.auth);
  if (!user) return redirect('/', { headers });
  return json({ name: user.name, connected: await checkApi(context.api) }, { headers });
}

export default function Workspace() {
  const { name, connected } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const refreshing = revalidator.state !== 'idle';

  return (
    <>
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-5 sm:px-8">
          <Brand />
          <form action="/logout" method="post">
            <Button type="submit" variant="outline">
              Sign out
            </Button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 pt-16 pb-12 sm:px-8 sm:pt-24">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Dashboard</h1>
        <p className="mt-3 text-base text-muted-foreground">Signed in as {name}.</p>

        <section
          aria-labelledby="api-heading"
          className="mt-10 max-w-2xl rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"
        >
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-primary">
                <Radio aria-hidden="true" className="size-[18px]" />
              </span>
              <div>
                <h2 id="api-heading" className="text-sm font-semibold">
                  API connection
                </h2>
                <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">
                  {refreshing ? 'Checking…' : connected ? 'API connected' : 'API unavailable'}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              className="self-start sm:self-auto"
              disabled={refreshing}
              onClick={() => revalidator.revalidate()}
            >
              <RefreshCw aria-hidden="true" className={refreshing ? 'animate-spin' : undefined} />
              Check again
            </Button>
          </div>
        </section>
      </main>
    </>
  );
}
