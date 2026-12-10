import { ArrowLeft, ChevronDown, LogOut, Radio } from 'lucide-react';
import { Link, data, redirect, useLoaderData, useRevalidator } from 'react-router';
import type { HeadersFunction, LoaderFunctionArgs, MetaFunction } from 'react-router';

import { Particles } from '@/components/ui/particles';
import { Brand } from '@/components/brand';
import { checkApi } from '@/lib/api.server';
import { getUser, isAdminUser } from '@/lib/auth.server';

import { GlassActionButton, GlassCard } from '../components/liquid-glass';
import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverDescription,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from '../components/liquid-glass/glass-popover';

export const meta: MetaFunction = () => [{ title: 'Admin · Whatsapify' }];

export const headers: HeadersFunction = ({ loaderHeaders }) => loaderHeaders;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const headers = { 'Cache-Control': 'no-store' };
  const user = await getUser(request, context.auth, context.api);
  if (!user) return redirect('/', { headers });
  if (!isAdminUser(user.email, context.auth.ADMIN_USERS)) return redirect('/rewind', { headers });

  return data({ name: user.name, connected: await checkApi(context.api) }, { headers });
}

export default function Admin() {
  const { name, connected } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const refreshing = revalidator.state !== 'idle';

  return (
    <>
      <Particles />
      <header className="relative z-20 px-4 pt-4 sm:px-8 sm:pt-6">
        <GlassCard
          live
          tint={0.28}
          className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 rounded-full px-3 pl-5 sm:px-4 sm:pl-6"
        >
          <Brand />
          <GlassPopover>
            <GlassPopoverTrigger
              aria-label={`Account menu for ${name}`}
              className="border-transparent bg-transparent px-4 text-sm text-foreground hover:bg-white/10"
            >
              <span className="max-w-40 truncate">{name}</span>
              <ChevronDown aria-hidden="true" className="size-4 opacity-70" />
            </GlassPopoverTrigger>
            <GlassPopoverContent over="edge" side="bottom" align="end" className="w-64">
              <GlassPopoverTitle>Admin workspace</GlassPopoverTitle>
              <GlassPopoverDescription>
                Manage the Whatsapify service connection.
              </GlassPopoverDescription>
              <Link
                to="/rewind"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-current/10 px-5 text-sm font-semibold hover:bg-current/15"
              >
                <ArrowLeft aria-hidden="true" />
                Dashboard
              </Link>
              <form action="/logout" method="post" className="flex justify-end">
                <GlassPopoverClose
                  type="button"
                  variant="solid"
                  onClick={(event) => event.currentTarget.form?.requestSubmit()}
                >
                  <LogOut aria-hidden="true" />
                  Log out
                </GlassPopoverClose>
              </form>
            </GlassPopoverContent>
          </GlassPopover>
        </GlassCard>
      </header>
      <main className="relative z-10 mx-auto max-w-5xl px-5 pt-10 pb-12 sm:px-8 sm:pt-16">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Admin</h1>
        <p className="mt-3 text-base text-muted-foreground">Administration and service health.</p>

        <section
          aria-labelledby="api-heading"
          className="mt-10 max-w-2xl rounded-2xl border border-border bg-card/80 p-5 shadow-sm backdrop-blur sm:p-6"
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
            <GlassActionButton
              material="tinted"
              className="self-start bg-primary text-primary-foreground sm:self-auto"
              pendingLabel="Checking"
              successLabel="Connected"
              disabled={refreshing}
              onAction={() => revalidator.revalidate()}
            >
              Check again
            </GlassActionButton>
          </div>
        </section>
      </main>
    </>
  );
}
