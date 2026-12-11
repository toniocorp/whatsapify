import {
  type ColumnDef,
  type SortingState,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table';
import { ArrowLeft, ChevronDown, LogOut, Music2, Play, ShieldCheck, Users } from 'lucide-react';
import { type MouseEvent, useMemo, useState } from 'react';
import { Link, data, redirect, useLoaderData } from 'react-router';
import type { HeadersFunction, LoaderFunctionArgs, MetaFunction } from 'react-router';

import { Brand } from '@/components/brand';
import { Card } from '@/components/card';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverDescription,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from '@/components/liquid-glass/glass-popover';
import { SpotifyPlayerProvider, useSpotifyPlayback } from '@/components/spotify-player';
import { SpotifyPlaylistButton } from '@/components/spotify-playlist-button';
import { Particles } from '@/components/ui/particles';
import { getRewind } from '@/lib/api.server';
import { getUser, isAdminUser } from '@/lib/auth.server';

export const meta: MetaFunction = () => [{ title: 'Dashboard · Whatsapify' }];
export const headers: HeadersFunction = ({ loaderHeaders }) => loaderHeaders;

export async function loader({ request, context }: LoaderFunctionArgs) {
  const headers = { 'Cache-Control': 'no-store' };
  const user = await getUser(request, context.auth, context.api);
  if (!user) return redirect('/', { headers });

  const rewind = await getRewind(context.api, {
    spotifyId: user.spotifyId,
    year: new Date().getUTCFullYear(),
    token: context.auth.API_TOKEN,
    chatId: context.auth.REWIND_CHAT_ID,
    allTime: true,
  });

  return data(
    {
      rewind,
      name: user.name,
      isAdmin: isAdminUser(user.spotifyId, context.auth.ADMIN_USERS),
    },
    { headers },
  );
}

function Metric({
  label,
  value,
  detail,
}: {
  label: string;
  value: string | number;
  detail?: string;
}) {
  return (
    <Card className="p-5">
      <p className="text-muted-foreground text-sm">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">{value}</p>
      {detail && <p className="text-muted-foreground mt-1 text-sm">{detail}</p>}
    </Card>
  );
}

function RankingList({
  rows,
  value,
}: {
  rows: Array<{ name: string; count: number }>;
  value?: string;
}) {
  return (
    <div className="mt-5 grid gap-2">
      {rows.map((row, index) => (
        <div
          key={`${row.name}-${index}`}
          className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-black/15 px-4 py-3"
        >
          <span className="min-w-0 truncate text-sm">
            <span className="text-muted-foreground mr-3">{index + 1}.</span>
            {row.name}
          </span>
          <strong className="shrink-0 tabular-nums">
            {value ? `${row.count} ${value}` : row.count}
          </strong>
        </div>
      ))}
    </div>
  );
}

type TrackRow = {
  name: string;
  artists: string[];
  imageUrl: string | null;
  spotifyUrl: string;
  sharedBy: string;
  sharedAt: string;
};

const trackDateFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});

function TrackTable({ tracks }: { tracks: TrackRow[] }) {
  const { play } = useSpotifyPlayback();
  const [sorting, setSorting] = useState<SortingState>([{ id: 'sharedAt', desc: true }]);
  const columns = useMemo<ColumnDef<TrackRow>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Track name',
        cell: ({ row }) => (
          <button
            type="button"
            className="text-left hover:underline"
            onClick={() => void play(row.original.spotifyUrl)}
          >
            {row.original.name}
          </button>
        ),
      },
      {
        id: 'artist',
        accessorFn: (row) => row.artists.join(', '),
        header: 'Artist',
      },
      { accessorKey: 'sharedBy', header: 'Shared by' },
      {
        accessorKey: 'sharedAt',
        header: 'Shared when',
        cell: ({ getValue }) => trackDateFormatter.format(new Date(getValue<string>())),
      },
      {
        id: 'spotify',
        header: 'Spotify',
        enableSorting: false,
        cell: ({ row }) => (
          <GlassButton
            size="sm"
            material="tinted"
            aria-label={`Play ${row.original.name}`}
            onClick={() => void play(row.original.spotifyUrl)}
            icon={<Play aria-hidden="true" />}
          >
            Play
          </GlassButton>
        ),
      },
    ],
    [play],
  );
  const table = useReactTable({
    data: tracks,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 50 } },
  });

  return (
    <div className="mt-5">
      <div className="overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="text-muted-foreground bg-white/[0.05] text-xs tracking-[0.12em] uppercase">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <th key={header.id} className="px-4 py-3 font-semibold">
                      {header.isPlaceholder ? null : (
                        <button
                          type="button"
                          className="hover:text-foreground inline-flex items-center gap-2 text-left disabled:cursor-default"
                          onClick={header.column.getToggleSortingHandler()}
                          disabled={!header.column.getCanSort()}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === 'asc'
                            ? '↑'
                            : sorted === 'desc'
                              ? '↓'
                              : header.column.getCanSort()
                                ? '↕'
                                : ''}
                        </button>
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-white/10">
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id} className="hover:bg-white/[0.04]">
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="px-4 py-3 align-middle">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
            {table.getRowModel().rows.length === 0 && (
              <tr>
                <td
                  colSpan={columns.length}
                  className="text-muted-foreground px-4 py-10 text-center"
                >
                  No tracks found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="text-muted-foreground mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <span>
          {tracks.length === 0
            ? '0 tracks'
            : `${table.getState().pagination.pageIndex * 50 + 1}–${Math.min((table.getState().pagination.pageIndex + 1) * 50, tracks.length)} of ${tracks.length} tracks`}
        </span>
        <div className="flex items-center gap-2">
          <GlassButton
            size="sm"
            material="clear"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
          >
            Previous
          </GlassButton>
          <span className="min-w-20 text-center tabular-nums">
            Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount() || 1}
          </span>
          <GlassButton
            size="sm"
            material="clear"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
          >
            Next
          </GlassButton>
        </div>
      </div>
    </div>
  );
}

export default function Dashboard() {
  return (
    <SpotifyPlayerProvider>
      <DashboardContent />
    </SpotifyPlayerProvider>
  );
}

function DashboardContent() {
  const { play } = useSpotifyPlayback();
  const { rewind, name, isAdmin } = useLoaderData<typeof loader>();

  if (!rewind) {
    return (
      <main className="grid min-h-screen place-items-center px-6 text-center">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard unavailable</h1>
          <p className="text-muted-foreground mt-2">We couldn’t load your rewind statistics.</p>
        </div>
      </main>
    );
  }

  const postingTotal = rewind.posting.earlyBird + rewind.posting.noon + rewind.posting.lateOwl;
  const latestTrack = rewind.allTracks.reduce<TrackRow | undefined>(
    (latest, track) => (!latest || track.sharedAt > latest.sharedAt ? track : latest),
    undefined,
  );
  const recentTracks = [...rewind.allTracks]
    .sort((a, b) => b.sharedAt.localeCompare(a.sharedAt))
    .slice(0, 6);

  return (
    <>
      <Particles />
      <header className="relative z-20 px-4 pt-4 sm:px-8 sm:pt-6">
        <Card className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 rounded-full px-3 pl-5 sm:px-4 sm:pl-6">
          <Brand />
          <div className="flex items-center gap-2">
            <Link
              to="/rewind"
              className="hidden items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold hover:bg-white/10 sm:inline-flex"
            >
              <ArrowLeft className="size-4" aria-hidden="true" /> Rewind
            </Link>
            <GlassPopover>
              <GlassPopoverTrigger
                aria-label={`Account menu for ${name}`}
                className="text-foreground border-transparent bg-transparent px-4 text-sm hover:bg-white/10"
              >
                <span className="max-w-32 truncate">{name}</span>
                <ChevronDown className="size-4 opacity-70" aria-hidden="true" />
              </GlassPopoverTrigger>
              <GlassPopoverContent over="edge" side="bottom" align="end" className="w-64">
                <GlassPopoverTitle>Account menu</GlassPopoverTitle>
                <GlassPopoverDescription>Manage your Whatsapify workspace.</GlassPopoverDescription>
                {isAdmin && (
                  <Link
                    to="/admin"
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-current/10 px-5 text-sm font-semibold hover:bg-current/15"
                  >
                    <ShieldCheck aria-hidden="true" className="size-4" /> Admin
                  </Link>
                )}
                <form action="/logout" method="post" className="flex justify-end">
                  <GlassPopoverClose
                    type="button"
                    variant="solid"
                    onClick={(event: MouseEvent<HTMLButtonElement>) =>
                      event.currentTarget.form?.requestSubmit()
                    }
                  >
                    <LogOut aria-hidden="true" /> Log out
                  </GlassPopoverClose>
                </form>
              </GlassPopoverContent>
            </GlassPopover>
          </div>
        </Card>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 pt-12 pb-40 sm:px-8 sm:pt-16">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="text-primary text-sm font-bold tracking-[0.2em] uppercase">
              All-time chat stats
            </p>
            <h1 className="mt-2 text-4xl font-semibold tracking-tight sm:text-6xl">
              Global dashboard
            </h1>
            <p className="text-muted-foreground mt-3 text-base">
              Everything you shared in {rewind.chatName}.
            </p>
            <p className="text-muted-foreground mt-2 text-sm">
              Updated on{' '}
              {latestTrack ? trackDateFormatter.format(new Date(latestTrack.sharedAt)) : '—'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <SpotifyPlaylistButton />
            <Link
              to="/rewind"
              className="bg-primary text-primary-foreground inline-flex w-fit items-center gap-2 rounded-full px-5 py-3 text-sm font-semibold sm:hidden"
            >
              <ArrowLeft className="size-4" aria-hidden="true" /> Back to rewind
            </Link>
          </div>
        </div>

        <iframe
          title="Whatsapify Spotify playlist"
          src="https://open.spotify.com/embed/playlist/3JOiQD0xGqncwpyv6BN8mj?utm_source=generator&theme=0"
          width="100%"
          height="152"
          loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          className="mt-8 rounded-xl border-0"
        />
        <section className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric
            label="Tracks shared in chat"
            value={rewind.allTracks.length.toLocaleString()}
            detail={`${rewind.user.tracks.toLocaleString()} shared by you across all time`}
          />
          <Metric
            label="Contributor rank"
            value={rewind.rank.position || '—'}
            detail={`of ${rewind.rank.totalPosters} contributors`}
          />
          <Metric
            label="Posting style"
            value={rewind.user.postingPeriod}
            detail={`Usually around ${rewind.user.averagePostingTime}`}
          />
          <Metric
            label="Top genre"
            value={rewind.user.topGenre}
            detail={`${rewind.user.name}'s favorite sound`}
          />
        </section>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <Card className="p-6">
            <div className="flex items-center gap-3">
              <Users className="text-primary size-5" aria-hidden="true" />
              <h2 className="text-xl font-semibold">Contributor leaderboard</h2>
            </div>
            <RankingList
              rows={rewind.ladder.map((row) => ({
                name: row.name,
                count: row.tracks,
              }))}
              value="tracks"
            />
          </Card>
          <Card className="p-6">
            <div className="flex items-center gap-3">
              <Music2 className="text-primary size-5" aria-hidden="true" />
              <h2 className="text-xl font-semibold">Posting rhythm</h2>
            </div>
            <div className="mt-6 grid gap-4">
              {[
                ['Early birds', rewind.posting.earlyBird, '6am–10am'],
                ['Noon posters', rewind.posting.noon, '10am–6pm'],
                ['Late owls', rewind.posting.lateOwl, '6pm–6am'],
              ].map(([label, count, hours]) => (
                <div key={label as string}>
                  <div className="flex justify-between text-sm">
                    <span>{label}</span>
                    <strong>{count}</strong>
                  </div>
                  <div className="bg-muted mt-2 h-2 overflow-hidden rounded-full">
                    <div
                      className="bg-primary h-full rounded-full"
                      style={{
                        width: `${postingTotal ? (Number(count) / postingTotal) * 100 : 0}%`,
                      }}
                    />
                  </div>
                  <p className="text-muted-foreground mt-1 text-xs">{hours}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <Card className="p-6">
            <h2 className="text-xl font-semibold">Your top artists</h2>
            <RankingList rows={rewind.userArtists} value="tracks" />
          </Card>
          <Card className="p-6">
            <h2 className="text-xl font-semibold">Most shared artists</h2>
            <RankingList rows={rewind.topArtists} value="tracks" />
          </Card>
          <Card className="p-6">
            <h2 className="text-xl font-semibold">Top genres</h2>
            <RankingList rows={rewind.genres} />
          </Card>
        </div>

        <Card className="mt-6 p-6">
          <h2 className="text-xl font-semibold">Recently shared tracks</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recentTracks.map((track) => (
              <article
                key={`${track.spotifyUrl}-${track.sharedAt}`}
                className="overflow-hidden rounded-2xl border border-white/10 bg-black/15"
              >
                {track.imageUrl ? (
                  <img src={track.imageUrl} alt="" className="aspect-square w-full object-cover" />
                ) : (
                  <div className="text-primary grid aspect-square w-full place-items-center bg-white/[0.08] text-6xl">
                    ♪
                  </div>
                )}
                <div className="p-4">
                  <button
                    type="button"
                    onClick={() => void play(track.spotifyUrl)}
                    className="block max-w-full truncate text-left font-semibold hover:underline"
                  >
                    {track.name}
                  </button>
                  <span className="text-muted-foreground mt-1 block truncate text-sm">
                    {track.artists.join(', ')}
                  </span>
                  <span className="text-muted-foreground mt-3 block truncate text-xs">
                    Shared by {track.sharedBy}
                  </span>
                  <div className="mt-4 flex items-center justify-between gap-3">
                    <time
                      className="text-muted-foreground truncate text-xs"
                      dateTime={track.sharedAt}
                    >
                      {trackDateFormatter.format(new Date(track.sharedAt))}
                    </time>
                    <GlassButton
                      size="sm"
                      material="tinted"
                      aria-label={`Play ${track.name}`}
                      onClick={() => void play(track.spotifyUrl)}
                      icon={<Play aria-hidden="true" />}
                    >
                      Play
                    </GlassButton>
                  </div>
                </div>
              </article>
            ))}
            {recentTracks.length === 0 && (
              <p className="text-muted-foreground py-6 text-center text-sm">No tracks found.</p>
            )}
          </div>
        </Card>

        <Card className="mt-6 p-6">
          <h2 className="text-xl font-semibold">All shared tracks</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Every Spotify track shared in this chat, across all years.
          </p>
          <TrackTable tracks={rewind.allTracks} />
        </Card>
      </main>
    </>
  );
}
