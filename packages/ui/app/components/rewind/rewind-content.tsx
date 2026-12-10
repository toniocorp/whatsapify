import { cn } from '@/lib/utils';
import { GlassCard } from '@/components/liquid-glass';

export function ArtistVignette({ imageUrl }: { imageUrl: string | null }) {
  return imageUrl ? (
    <img
      className="mt-6 block size-[clamp(7rem,17vw,12rem)] rounded-full object-cover shadow-[0_0_0_1px_color-mix(in_srgb,var(--rewind-accent)_55%,transparent),0_0_70px_color-mix(in_srgb,var(--rewind-accent)_42%,transparent)]"
      src={imageUrl}
      alt=""
    />
  ) : (
    <span
      className="mt-6 grid size-[clamp(7rem,17vw,12rem)] place-items-center rounded-full bg-white/[0.08] text-6xl text-[var(--rewind-accent)] shadow-[0_0_0_1px_color-mix(in_srgb,var(--rewind-accent)_55%,transparent),0_0_70px_color-mix(in_srgb,var(--rewind-accent)_42%,transparent)]"
      aria-hidden="true"
    >
      ♪
    </span>
  );
}

export function RankingRows({
  rows,
  highlight,
  valueKey,
}: {
  rows: Array<{
    name: string;
    posts?: number;
    tracks?: number;
    count?: number;
    imageUrl?: string | null;
    spotifyUrl?: string | null;
  }>;
  highlight?: string;
  valueKey?: 'count' | 'posts' | 'tracks';
}) {
  return (
    <div className="mt-6 grid w-[min(100%,38rem)] animate-[rewind-list-in_0.8s_ease_both] gap-[0.55rem] motion-reduce:animate-none">
      {rows.map((row, index) => (
        <GlassCard
          live
          key={`${row.name}-${index}`}
          className={cn(
            'text-muted-foreground overflow-hidden rounded-[0.9rem] border border-white/9 bg-black/18',
            row.name === highlight
              ? 'text-foreground border-[color-mix(in_srgb,var(--rewind-accent)_50%,transparent)]'
              : '',
          )}
        >
          <a
            href={row.spotifyUrl ?? undefined}
            target={row.spotifyUrl ? '_blank' : undefined}
            rel={row.spotifyUrl ? 'noreferrer' : undefined}
            className="flex items-center justify-between gap-4 px-4 py-[0.8rem] transition-colors hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--rewind-accent)"
          >
            <span className="flex min-w-0 items-center gap-3">
              {row.imageUrl !== undefined &&
                (row.imageUrl ? (
                  <img
                    className="size-9 shrink-0 rounded-full object-cover"
                    src={row.imageUrl}
                    alt=""
                  />
                ) : (
                  <span
                    className="grid size-9 shrink-0 place-items-center rounded-full bg-white/[0.08] text-lg text-[var(--rewind-accent)]"
                    aria-hidden="true"
                  >
                    ♪
                  </span>
                ))}
              <span className="truncate">
                {index + 1}. {row.name}
              </span>
            </span>
            <strong>
              {valueKey ? (row[valueKey] ?? 0) : (row.count ?? row.tracks ?? row.posts ?? 0)}
            </strong>
          </a>
        </GlassCard>
      ))}
    </div>
  );
}

export function TrackRows({
  rows,
}: {
  rows: Array<{
    name: string;
    spotifyUrl: string;
    sharedBy: string;
    sharedAt: string;
  }>;
}) {
  const dateFormatter = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <div className="mt-6 grid w-[min(100%,42rem)] animate-[rewind-list-in_0.8s_ease_both] gap-[0.55rem] motion-reduce:animate-none">
      {rows.map((row, index) => (
        <a
          key={`${row.spotifyUrl}-${row.sharedAt}-${index}`}
          href={row.spotifyUrl}
          target="_blank"
          rel="noreferrer"
          className="text-muted-foreground grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 rounded-[0.9rem] border border-white/9 bg-black/18 px-4 py-[0.8rem] transition-colors hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--rewind-accent)"
        >
          <span className="text-(--rewind-accent) tabular-nums">{index + 1}.</span>
          <strong className="text-foreground min-w-0 truncate">{row.name}</strong>
          <span className="row-span-2 text-right text-xs">
            {dateFormatter.format(new Date(row.sharedAt))}
          </span>
          <span className="col-start-2 text-sm">shared by {row.sharedBy}</span>
        </a>
      ))}
    </div>
  );
}
