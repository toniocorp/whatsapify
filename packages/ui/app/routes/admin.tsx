import {
  ArrowLeft,
  ChevronDown,
  ListMusic,
  LogOut,
  Music2,
  Radio,
  Upload,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, data, redirect, useFetcher, useLoaderData, useRevalidator } from 'react-router';
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
  MetaFunction,
} from 'react-router';

import { Brand } from '@/components/brand';
import { Card } from '@/components/card';
import { Particles } from '@/components/ui/particles';
import {
  type ManagedChat,
  type ManagedUser,
  type PlaylistStatus,
  adminChats,
  adminRequest,
} from '@/lib/admin.server';
import { checkApi } from '@/lib/api.server';
import { getUser, isAdminUser } from '@/lib/auth.server';

import { GlassActionButton, GlassButton } from '../components/liquid-glass';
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
  if (!isAdminUser(user.spotifyId, context.auth.ADMIN_USERS))
    return redirect('/rewind', { headers });

  const [users, chats, connected] = await Promise.all([
    adminRequest<ManagedUser[]>(context.api, context.auth.API_TOKEN, '/v1/users')
      .then((items) => ({ items, error: null as string | null }))
      .catch(() => ({
        items: [] as ManagedUser[],
        error: 'Users could not be loaded. Refresh to try again.',
      })),
    adminChats(context.api, context.auth.API_TOKEN)
      .then((items) => ({ items, error: null as string | null }))
      .catch(() => ({
        items: [] as ManagedChat[],
        error: 'Chats could not be loaded. Refresh to try again.',
      })),
    checkApi(context.api),
  ]);
  return data({ name: user.name, connected, users, chats }, { headers });
}

type AdminResult = {
  message: string;
  ok: boolean;
  playlist?: PlaylistStatus;
  refreshCounts?: boolean;
  next?: { intent: string; id: string; total: string } | null;
};

export async function action({ request, context }: ActionFunctionArgs) {
  const headers = { 'Cache-Control': 'no-store' };
  const reply = (message: string, ok: boolean, status = 200) =>
    data<AdminResult>({ message, ok }, { status, headers });
  if (request.method !== 'POST' || request.headers.get('Origin') !== new URL(request.url).origin)
    return reply('Request rejected.', false, 403);
  const user = await getUser(request, context.auth, context.api);
  if (!user || !isAdminUser(user.spotifyId, context.auth.ADMIN_USERS))
    return reply('Administrator access is required.', false, 403);
  if (Number(request.headers.get('Content-Length')) > 3 * 1024 * 1024)
    return reply('Upload a text export up to 2 MiB.', false, 413);
  const form = await request.formData();
  const field = (name: string) => String(form.get(name) ?? '').trim();
  const intent = field('intent');
  const id = encodeURIComponent(field('id'));
  const api = <T,>(path: string, method: string, body?: unknown) =>
    adminRequest<T>(context.api, context.auth.API_TOKEN, path, method, body);
  try {
    if (intent === 'import') {
      const file = form.get('file');
      if (!(file instanceof File) || !file.size || !/\.txt$/i.test(file.name))
        return reply(
          'Choose a non-empty WhatsApp .txt export. Unzip the export first if needed.',
          false,
          400,
        );
      if (file.size > 2 * 1024 * 1024) return reply('File exceeds 2 MiB.', false, 413);
      const upload = new FormData();
      upload.set('file', file);
      upload.set('chatId', field('id'));
      upload.set('timeZone', field('timeZone'));
      upload.set('dateOrder', field('dateOrder'));
      const result = await api<{ inserted: number; duplicates: number }>(
        '/v1/messages/import',
        'POST',
        upload,
      );
      return reply(
        `${result.inserted} messages imported · ${result.duplicates} duplicates skipped.`,
        true,
      );
    }
    if (intent === 'tracks' || intent === 'artists') {
      const path = intent === 'tracks' ? 'tracks/sync' : 'artists/genres/sync';
      const result = await api<{ synced: number; remaining: number; failed: number | string[] }>(
        '/v1/messages/' + path,
        'POST',
        { chatId: field('id'), limit: 25 },
      );
      const failed = Array.isArray(result.failed) ? result.failed.length : result.failed;
      const total = (Number(field('total')) || 0) + result.synced;
      const more = result.remaining > 0 && result.synced > 0 && !failed;
      const label = total === 1 ? intent.slice(0, -1) : intent;
      const message =
        `${total} ${label} synced · ${result.remaining} remaining.` +
        (failed
          ? ` ${failed} failed. Retry later.`
          : result.remaining && !more
            ? ' Some items are unavailable. Retry later.'
            : '');
      return data<AdminResult>(
        {
          message,
          ok: more || result.remaining === 0,
          next: more ? { intent, id: field('id'), total: String(total) } : null,
        },
        { headers },
      );
    }
    if (intent === 'create' || intent === 'save-user') {
      await api(
        '/v1/users' + (intent === 'create' ? '' : '/' + id),
        intent === 'create' ? 'POST' : 'PATCH',
        {
          firstName: field('firstName') || null,
          lastName: field('lastName') || null,
          preferredPseudo: field('preferredPseudo') || null,
          spotifyId: field('spotifyId') || null,
        },
      );
      return reply(intent === 'create' ? 'User created.' : 'User saved.', true);
    }
    if (intent === 'merge') {
      if (field('confirmed') !== 'yes')
        return reply('Confirm that these profiles belong to the same person.', false, 400);
      await api('/v1/users/' + id + '/merge', 'POST', { sourceUserId: field('sourceUserId') });
      return reply('Message profile linked. Its history now belongs to the selected user.', true);
    }
    if (intent === 'save-playlist') {
      await api('/v1/chats/' + id, 'PATCH', {
        spotifyPlaylistId: field('spotifyPlaylistId') || null,
      });
      return reply('Playlist saved.', true);
    }
    if (intent === 'sync') {
      const result = await api<{ added: number; reordered: number }>(
        '/v1/chats/' + id + '/playlist/sync',
        'POST',
      );
      return data<AdminResult>(
        {
          ok: true,
          message: `Playlist synced · ${result.added} added · ${result.reordered} reordered.`,
          refreshCounts: true,
        },
        { headers },
      );
    }
    if (intent === 'playlist-status') {
      const status = await api<PlaylistStatus>('/v1/chats/' + id + '/playlist', 'GET');
      return data<AdminResult>({ message: '', ok: true, playlist: status }, { headers });
    }
    return reply('Unknown action.', false, 400);
  } catch (error) {
    return reply(
      error instanceof Error ? error.message : 'The request failed. Try again.',
      false,
      400,
    );
  }
}

export default function Admin() {
  const { name, connected, users, chats } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const refreshing = revalidator.state !== 'idle';

  return (
    <>
      <Particles />
      <header className="relative z-20 px-4 pt-4 sm:px-8 sm:pt-6">
        <Card className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 rounded-full px-3 pl-5 sm:px-4 sm:pl-6">
          <Brand />
          <GlassPopover>
            <GlassPopoverTrigger
              aria-label={`Account menu for ${name}`}
              className="text-foreground border-transparent bg-transparent px-4 text-sm hover:bg-white/10"
            >
              <span className="max-w-40 truncate">{name}</span>
              <ChevronDown aria-hidden="true" className="size-4 opacity-70" />
            </GlassPopoverTrigger>
            <GlassPopoverContent over="edge" side="bottom" align="end" className="w-64">
              <GlassPopoverTitle>Admin workspace</GlassPopoverTitle>
              <GlassPopoverDescription>
                Manage people, access, and playlists.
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
        </Card>
      </header>
      <main className="relative z-10 mx-auto max-w-5xl px-5 pt-10 pb-12 sm:px-8 sm:pt-16">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Admin</h1>
        <p className="text-muted-foreground mt-3 text-base">
          People, application access, and Spotify playlists.
        </p>

        <section aria-labelledby="playlists-heading" className="mt-12">
          <h2 id="playlists-heading" className="text-2xl font-semibold">
            Chat updates
          </h2>
          <p className="text-muted-foreground mt-2 text-sm">
            Automatic sync is paused. Upload the export, then sync tracks, artists and the playlist
            in order.
          </p>
          {chats.error && (
            <p role="alert" className="mt-4">
              {chats.error}
            </p>
          )}
          {!chats.error && !chats.items.length && (
            <p className="text-muted-foreground mt-4">
              Register a chat through the API before uploading an export.
            </p>
          )}
          <div className="mt-5 grid gap-4">
            {chats.items.map((chat) => (
              <ChatCard key={chat.id + chat.spotifyPlaylistId} chat={chat} />
            ))}
          </div>
        </section>
        <UserManagement users={users.items} error={users.error} />
        <Card as="section" aria-labelledby="api-heading" className="mt-10 max-w-2xl p-5 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="bg-muted text-primary grid size-10 shrink-0 place-items-center rounded-xl">
                <Radio aria-hidden="true" className="size-[18px]" />
              </span>
              <div>
                <h2 id="api-heading" className="text-sm font-semibold">
                  API connection
                </h2>
                <p className="text-muted-foreground mt-1 text-sm" aria-live="polite">
                  {refreshing ? 'Checking…' : connected ? 'API connected' : 'API unavailable'}
                </p>
              </div>
            </div>
            <GlassActionButton
              material="tinted"
              className="bg-primary text-primary-foreground self-start sm:self-auto"
              pendingLabel="Checking"
              successLabel="Connected"
              disabled={refreshing}
              onAction={() => revalidator.revalidate()}
            >
              Check again
            </GlassActionButton>
          </div>
        </Card>
      </main>
    </>
  );
}

const inputStyle =
  'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary';
const buttonStyle =
  'rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50';
function Feedback({ result }: { result?: { message: string; ok: boolean } }) {
  return result?.message ? (
    <p role={result.ok ? 'status' : 'alert'} className="mt-3 text-sm">
      {result.message}
    </p>
  ) : null;
}
function UserManagement({ users, error }: { users: ManagedUser[]; error: string | null }) {
  const [query, setQuery] = useState('');
  const create = useFetcher<typeof action>();
  const visible = users.filter((user) =>
    [
      user.firstName,
      user.lastName,
      [user.firstName, user.lastName].join(' '),
      user.preferredPseudo,
      user.spotifyId,
      ...user.aliases,
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <section aria-labelledby="users-heading" className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="users-heading" className="text-2xl font-semibold">
          Users
        </h2>
        <p className="text-muted-foreground text-sm">
          {users.length} profiles · {users.filter((user) => user.spotifyId).length} with access
        </p>
      </div>
      <p className="text-muted-foreground mt-2 text-sm">
        Set a Spotify ID for direct access. With both names and no Spotify ID, anyone who knows the
        name can claim the profile through Spotify. To revoke access, clear the ID and at least one
        name.
      </p>
      {error && (
        <p role="alert" className="mt-4">
          {error}
        </p>
      )}
      <Card as="details" className="mt-5 p-5 sm:p-6">
        <summary className="cursor-pointer font-semibold">Create a user</summary>
        <create.Form method="post" className="mt-4 grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="intent" value="create" />
          <NameFields />
          <label className="text-sm">
            Display name
            <input className={inputStyle} name="preferredPseudo" required maxLength={256} />
          </label>
          <label className="text-sm">
            Spotify ID
            <input
              className={inputStyle}
              name="spotifyId"
              type="text"
              maxLength={254}
              placeholder="Optional — grants access"
            />
          </label>
          <div className="sm:col-span-2">
            <GlassButton
              type="submit"
              className={buttonStyle}
              disabled={create.state !== 'idle' || !!error}
            >
              {create.state !== 'idle' ? 'Creating…' : 'Create user'}
            </GlassButton>
            <Feedback result={create.data} />
          </div>
        </create.Form>
      </Card>
      <label className="mt-5 block text-sm">
        Find a user
        <input
          type="search"
          className={inputStyle}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Name, Spotify ID, or message alias"
        />
      </label>
      <div className="mt-4 grid gap-4">
        {visible.map((user) => (
          <UserCard key={user.id} user={user} users={users} />
        ))}
      </div>
      {!error && !visible.length && (
        <p className="text-muted-foreground mt-4 text-sm">
          {users.length
            ? 'No users match your search.'
            : 'No users yet. Create one or import message history.'}
        </p>
      )}
    </section>
  );
}
function UserCard({ user, users }: { user: ManagedUser; users: ManagedUser[] }) {
  const save = useFetcher<typeof action>();
  const merge = useFetcher<typeof action>();
  const sources = users.filter(
    (source) => source.id !== user.id && source.canMerge && source.messageProfiles.length > 0,
  );
  return (
    <Card as="article" className="p-5 sm:p-6">
      <div className="flex flex-wrap justify-between gap-2">
        <h3 className="font-semibold">
          {user.preferredPseudo || user.aliases[0] || user.spotifyId || 'Unnamed user'}
        </h3>
        <span className="text-muted-foreground text-xs">
          {user.spotifyId
            ? 'Access granted'
            : user.firstName && user.lastName
              ? 'Awaiting Spotify link'
              : 'No application access'}{' '}
          · {user.messageCount} messages
        </span>
      </div>
      <p className="text-muted-foreground mt-1 font-mono text-xs break-all">{user.id}</p>
      <save.Form method="post" className="mt-4 grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="intent" value="save-user" />
        <NameFields user={user} />
        <input type="hidden" name="id" value={user.id} />
        <label className="text-sm">
          Display name
          <input
            className={inputStyle}
            name="preferredPseudo"
            defaultValue={user.preferredPseudo ?? ''}
            maxLength={256}
          />
        </label>
        <label className="text-sm">
          Spotify ID
          <input
            className={inputStyle}
            name="spotifyId"
            type="text"
            defaultValue={user.spotifyId ?? ''}
            maxLength={254}
            placeholder="Optional"
          />
        </label>
        <div className="sm:col-span-2">
          <GlassButton type="submit" className={buttonStyle} disabled={save.state !== 'idle'}>
            {save.state !== 'idle' ? 'Saving…' : 'Save user'}
          </GlassButton>
          <Feedback result={save.data} />
        </div>
      </save.Form>
      <details className="border-border mt-5 border-t pt-4">
        <summary className="cursor-pointer text-sm font-medium">
          Message profiles ({user.messageProfiles.length})
        </summary>
        <ul className="mt-3 space-y-2 text-sm">
          {user.messageProfiles.map((profile) => (
            <li key={profile.chatId + profile.pseudo}>
              <span className="font-medium">{profile.pseudo}</span>
              <span className="text-muted-foreground"> · {profile.chatName}</span>
            </li>
          ))}
        </ul>
        {!user.messageProfiles.length && (
          <p className="text-muted-foreground mt-3 text-sm">No message profiles linked yet.</p>
        )}
        {sources.length > 0 && (
          <merge.Form method="post" className="mt-4 space-y-3">
            <input type="hidden" name="intent" value="merge" />
            <input type="hidden" name="id" value={user.id} />
            <label className="block text-sm">
              Link another message profile
              <select name="sourceUserId" required className={inputStyle} defaultValue="">
                <option value="" disabled>
                  Select a message user
                </option>
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.preferredPseudo || source.aliases.join(', ')} — {source.messageCount}{' '}
                    messages ·{' '}
                    {source.messageProfiles.map((profile) => profile.chatName).join(', ')} ·{' '}
                    {source.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-muted-foreground text-xs">
              This permanently moves the selected profile’s messages, aliases, and reactions into
              this user. Profiles with application access cannot be merged away.
            </p>
            <label className="flex items-start gap-2 text-sm">
              <input className="mt-1" type="checkbox" name="confirmed" value="yes" required />
              These profiles belong to the same person.
            </label>
            <GlassButton type="submit" className={buttonStyle} disabled={merge.state !== 'idle'}>
              {merge.state !== 'idle' ? 'Linking…' : 'Link message profile'}
            </GlassButton>
          </merge.Form>
        )}
        <Feedback result={merge.data} />
      </details>
    </Card>
  );
}
function ChatCard({ chat }: { chat: ManagedChat }) {
  const update = useFetcher<typeof action>();
  const sync = useFetcher<typeof action>();
  const inspect = useFetcher<typeof action>();
  const upload = useFetcher<typeof action>();
  const next = sync.data?.next;
  const syncSubmit = sync.submit;
  const busy =
    sync.state !== 'idle' || !!next || upload.state !== 'idle' || update.state !== 'idle';
  const running = sync.formData?.get('intent') ?? next?.intent;
  useEffect(() => {
    if (next && sync.state === 'idle') void syncSubmit(next, { method: 'post' });
  }, [next, sync.state, syncSubmit]);
  const status = inspect.data?.playlist;
  const { submit } = inspect;
  const playlistResult = sync.data?.refreshCounts ? sync.data : undefined;
  useEffect(() => {
    if (chat.spotifyPlaylistId)
      submit({ intent: 'playlist-status', id: chat.id }, { method: 'post' });
  }, [chat.id, chat.spotifyPlaylistId, playlistResult, upload.data, submit]);
  return (
    <Card as="article" className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">{chat.name}</h3>
        {chat.spotifyPlaylistId && (
          <a
            className="text-sm underline underline-offset-4"
            href={'https://open.spotify.com/playlist/' + chat.spotifyPlaylistId}
            target="_blank"
            rel="noreferrer"
          >
            Open in Spotify ↗
          </a>
        )}
      </div>
      <upload.Form method="post" encType="multipart/form-data" className="mt-5">
        <input type="hidden" name="intent" value="import" />
        <input type="hidden" name="id" value={chat.id} />
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-auto text-sm">
            WhatsApp export (.txt, up to 2 MiB)
            <input
              type="file"
              name="file"
              required
              accept=".txt,text/plain"
              className={
                inputStyle + ' file:text-primary file:mr-3 file:cursor-pointer file:font-semibold'
              }
            />
          </label>
          <GlassButton
            type="submit"
            className={buttonStyle}
            disabled={busy}
            icon={<Upload aria-hidden="true" />}
          >
            {upload.state !== 'idle' ? 'Importing…' : 'Upload chat export'}
          </GlassButton>
        </div>
        <details className="mt-3 text-sm">
          <summary className="text-muted-foreground cursor-pointer">Export settings</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label>
              Time zone
              <input
                className={inputStyle}
                name="timeZone"
                defaultValue="Europe/Brussels"
                maxLength={100}
              />
            </label>
            <label>
              Date order
              <select className={inputStyle} name="dateOrder" defaultValue="DMY">
                <option value="DMY">Day / Month / Year</option>
                <option value="MDY">Month / Day / Year</option>
              </select>
            </label>
          </div>
        </details>
        <Feedback result={upload.data} />
      </upload.Form>
      <div className="border-border mt-5 flex flex-wrap gap-3 border-t pt-5">
        {(
          [
            ['tracks', 'Sync tracks', Music2],
            ['artists', 'Sync artists', Users],
            ['sync', 'Sync playlist', ListMusic],
          ] as const
        ).map(([intent, label, Icon]) => (
          <sync.Form method="post" key={intent}>
            <input type="hidden" name="intent" value={intent} />
            <input type="hidden" name="id" value={chat.id} />
            <GlassButton
              type="submit"
              className={buttonStyle}
              disabled={busy || (intent === 'sync' && !chat.spotifyPlaylistId)}
              icon={<Icon aria-hidden="true" />}
            >
              {running === intent ? 'Syncing…' : label}
            </GlassButton>
          </sync.Form>
        ))}
      </div>
      <Feedback result={sync.data} />
      <update.Form method="post" className="mt-4 flex flex-wrap items-end gap-3">
        <input type="hidden" name="intent" value="save-playlist" />
        <input type="hidden" name="id" value={chat.id} />
        <label className="min-w-0 flex-1 text-sm">
          Spotify playlist ID
          <input
            className={inputStyle}
            name="spotifyPlaylistId"
            defaultValue={chat.spotifyPlaylistId ?? ''}
            pattern="[A-Za-z0-9]{22}"
            placeholder="22-character playlist ID"
          />
        </label>
        <GlassButton type="submit" className={buttonStyle} disabled={busy}>
          {update.state !== 'idle' ? 'Saving…' : 'Save playlist'}
        </GlassButton>
      </update.Form>
      <Feedback result={update.data} />
      {!chat.spotifyPlaylistId ? (
        <p className="text-muted-foreground mt-4 text-sm">
          No playlist connected. Add a Spotify playlist ID to enable synchronization.
        </p>
      ) : (
        <>
          <div className="mt-5 flex flex-wrap gap-3">
            <inspect.Form method="post">
              <input type="hidden" name="intent" value="playlist-status" />
              <input type="hidden" name="id" value={chat.id} />
              <GlassButton
                type="submit"
                className={buttonStyle}
                disabled={inspect.state !== 'idle'}
              >
                {inspect.state !== 'idle'
                  ? 'Reading Spotify…'
                  : status
                    ? 'Refresh counts'
                    : 'Load playlist status'}
              </GlassButton>
            </inspect.Form>
          </div>
          <Feedback result={inspect.data} />

          {status && (
            <>
              <dl className="mt-5 grid grid-cols-3 gap-3">
                {[
                  ['In playlist', status.total],
                  ['Waiting to add', status.pending],
                  ['Unique shared tracks', status.shared],
                ].map(([label, count]) => (
                  <div key={label} className="bg-muted/50 rounded-xl p-3">
                    <dt className="text-muted-foreground text-xs">{label}</dt>
                    <dd className="mt-1 text-2xl font-semibold">{count ?? '—'}</dd>
                  </div>
                ))}
              </dl>
              {status.error && (
                <p role="alert" className="mt-3 text-sm">
                  {status.error} Counts are unavailable.
                </p>
              )}
              <div className="text-muted-foreground mt-4 space-y-1 text-xs">
                <p>Counts checked: {status.checkedAt || 'Unavailable'}</p>
                <p>
                  Last successful sync:{' '}
                  {status.history?.succeededAt || 'No recorded synchronization'}
                </p>
                <p>Last attempt: {status.history?.attemptedAt || 'None recorded'}</p>
                {status.history?.succeededAt && (
                  <p>
                    Last successful result: {status.history.added ?? 0} added ·{' '}
                    {status.history.reordered ?? 0} reordered
                  </p>
                )}
                {status.history?.error && (
                  <p role="alert">Last sync failed: {status.history.error}</p>
                )}
                <p>
                  Waiting counts unique shared tracks missing from Spotify. Synchronization also
                  restores message order.
                </p>
              </div>
            </>
          )}
        </>
      )}
    </Card>
  );
}

function NameFields({ user }: { user?: ManagedUser }) {
  return (
    <>
      <label className="text-sm">
        First name
        <input
          className={inputStyle}
          name="firstName"
          defaultValue={user?.firstName ?? ''}
          maxLength={100}
        />
      </label>
      <label className="text-sm">
        Last name
        <input
          className={inputStyle}
          name="lastName"
          defaultValue={user?.lastName ?? ''}
          maxLength={100}
        />
      </label>
    </>
  );
}
