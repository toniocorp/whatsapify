# Whatsapify

Import Spotify tracks from WhatsApp chats or text files into a Spotify playlist. Generate contribution reports from exported WhatsApp chats.

## Setup

Use Node.js 22 or newer and pnpm 12.

```bash
pnpm install
cp .env.template .env
pnpm dev:cli
```

Add your Spotify app credentials to `.env` and register the exact redirect URI in the Spotify dashboard. The default is `http://127.0.0.1:3000`. Set `SPOTIFY_PLAYLIST_ID` to the 22-character ID in the playlist's share URL. Authenticate with an account that can edit the playlist.

Running the CLI without arguments opens the interactive wizard. For WhatsApp imports, choose **Select WhatsApp chat** to look up and save a chat ID. When prompted, scan the QR code using **Linked Devices** in the WhatsApp app. Imports can scan the recent messages you specify or all history available to the linked client.

## Commands

```bash
pnpm dev:cli auth
pnpm dev:cli from-file --file ./data.txt
pnpm dev:cli from-whatsapp --limit 1000
pnpm dev:cli analyze-contributions --file ./data.txt
```

The import commands use `.env` defaults for omitted arguments. Use `--playlist <id>` or `--chat <id>` to override those defaults. Contribution analysis writes `user_contributions.csv` and `detailed_contributions.txt` in the current directory.

Spotify authentication saves the access token and refresh token in `.env`. If you authenticated with an older version and the existing access token expires, run `pnpm dev:cli auth` to obtain a refresh token.

## Workspace

The workspace uses TypeScript 7 and builds packages in dependency order.

| Package            | Responsibility                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| `@whatsapify/core` | Parse WhatsApp exports, extract Spotify track IDs, summarize contributions, and update Spotify playlists. |
| `@whatsapify/cli`  | Run commands and prompts, read files or WhatsApp messages, handle local Spotify login, and write reports. |
| `@whatsapify/api`  | Run the Hono API on Cloudflare Workers and expose the OpenAPI contract.                                   |
| `@whatsapify/ui`   | Run the Remix web app on its own Worker and call the API through a service binding.                       |

Consumers import the public API from `@whatsapify/core`. Playlist updates take an access-token provider and a fetch function so each consumer supplies its own authentication and HTTP implementation.

```bash
pnpm lint
pnpm format:check
pnpm typecheck
pnpm build
pnpm dev:cli --help
```

## Cloudflare Worker API

Start the Hono Worker locally with `pnpm dev:api`. The API accepts JSON request bodies and runs without filesystem access.

| Method and route                                 | Input                                                                                                                                |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /health`                                    | Liveness check                                                                                                                       |
| `POST /v1/exports/analyze`                       | A multipart `file` (up to 2 MiB) or JSON `{ "text": "WhatsApp export text" }`. Returns message counts and shared-link contributions. |
| `POST /v1/tracks/extract`                        | `{ "text": "Text containing Spotify links" }`. Returns unique track IDs.                                                             |
| `POST /v1/spotify/playlists/{playlistId}/tracks` | `{ "trackIds": ["..."] }` and a Spotify access token in the `Authorization: Bearer …` header.                                        |
| `GET /openapi.json`                              | OpenAPI 3.0 schema                                                                                                                   |

Open [Scalar](http://localhost:8787/docs) to browse and try the API routes. Export the schema with `curl --fail http://localhost:8787/openapi.json -o openapi.json`. Run the API tests with `pnpm --filter @whatsapify/api test`.

The Worker uses local KV and D1 bindings during development. Replace the placeholder resource IDs in `packages/api/wrangler.jsonc` before deploying with `pnpm --filter @whatsapify/api deploy`. The current routes process uploads in memory, and the playlist route uses the caller's Spotify token for that request.

For playlist synchronization, configure `SPOTIFY_REFRESH_TOKEN` on the API Worker. `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` identify the Spotify application and are sufficient for metadata reads, but Client Credentials tokens cannot modify a user's playlist. The refresh token must come from a Spotify authorization using `playlist-read-private`, `playlist-read-collaborative`, `playlist-modify-public`, and `playlist-modify-private` scopes.

### Stored messages

Generate schema migrations with Drizzle Kit and apply them to the local D1 binding with Wrangler.

```bash
pnpm --filter @whatsapify/api db:generate
pnpm --filter @whatsapify/api db:migrate:local
```

Copy `packages/api/.dev.vars.example` to `packages/api/.dev.vars` and set `API_TOKEN` for local development. Set `API_TOKEN` as a Worker secret in production. Send it in `Authorization: Bearer …` when calling message routes. To apply migrations to a configured Cloudflare database, use `pnpm --filter @whatsapify/api db:migrate:remote`.

| Method and route                        | Behavior                                                                                                                                                                                                                   |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/messages`                     | Accepts `chatId`, `sourceMessageId`, `authorPseudo`, `body`, and an ISO 8601 `sentAt`. Returns `201` for a new message or `200` with the stored message when the same chat and source ID are submitted again.              |
| `GET /v1/messages`                      | Lists messages in ingestion order. Supports `chatId`, `limit`, and `after` (the `nextCursor` from the previous page).                                                                                                      |
| `GET /v1/messages/{id}`                 | Reads a stored message by its numeric database ID.                                                                                                                                                                         |
| `PATCH /v1/messages/{id}`               | Changes `body`, `authorPseudo`, or `sentAt`.                                                                                                                                                                               |
| `DELETE /v1/messages/{id}`              | Deletes a stored message and returns `204`.                                                                                                                                                                                |
| `GET /v1/messages/{id}/tracks`          | Fetches and stores Spotify metadata for every Spotify track link in one message.                                                                                                                                           |
| `POST /v1/messages/tracks/sync`         | Fetches and stores missing Spotify track and artist identity metadata from every stored message; optionally accepts `{ "chatId": "…" }`. Uses a KV-cached Spotify Client Credentials access token renewed when it expires. |
| `POST /v1/messages/artists/genres/sync` | Fetches missing Spotify artist genres independently; accepts `{ "chatId": "…", "limit": 50 }` and reports `synced`, `failed`, and `remaining`.                                                                             |
| `POST /v1/chats/{chatId}/playlist/sync` | Immediately synchronizes the configured chat playlist; adds missing tracks and restores message order.                                                                                                                     |
| `GET /v1/messages/tracks/sync/status`   | Returns the latest scheduled Spotify synchronization result stored in KV.                                                                                                                                                  |
| `GET /v1/spotify/tracks`                | Lists stored Spotify tracks with `limit` and `after` pagination.                                                                                                                                                           |
| `GET /v1/spotify/tracks/{id}`           | Returns one stored Spotify track.                                                                                                                                                                                          |
| `GET /v1/spotify/artists`               | Lists stored Spotify artists with `limit` and `after` pagination.                                                                                                                                                          |
| `GET /v1/spotify/artists/{id}`          | Returns one stored Spotify artist.                                                                                                                                                                                         |

#### Message authors

Messages return a stable `userId`, an `authorName` for display, and any Spotify track IDs found in the body. The API preserves line breaks and normalizes `sentAt` to UTC. The legacy `authorId` field is accepted as an input alias for `authorPseudo` and returns the display name for existing clients.

WhatsApp aliases are exact, chat-scoped reconciliation keys. When a known user changes their pseudonym, send the new `authorPseudo` with that user's `userId`. If both pseudonyms already have provisional users, call `POST /v1/users/{userId}/merge` with `{ "sourceUserId": "…" }`. This transfers messages, aliases, and reactions to the target user. Confirm that the aliases belong to the same person before merging.

Apply migration `0004_user_names.sql` before updating the API and UI. In Admin → Users or via the protected `PATCH /v1/users/{userId}` endpoint, set `spotifyId` for direct sign-in or provide both `firstName` and `lastName` for first-time linking. Existing names start empty. Spotify IDs are trimmed, case-sensitive and unique.

**Anyone who knows an unlinked person's name can claim that profile with their own Spotify account.** Use direct Spotify IDs for sensitive profiles. To revoke access, clear the Spotify ID and at least one name.

After Spotify authorization, an unknown account has ten minutes to enter both names. The UI sends the verified identifiers to the protected `POST /v1/users/spotify-link` endpoint. A single matching profile with no Spotify ID is linked automatically. Duplicate names, including already linked namesakes, are rejected. Matching normalizes whitespace and ignores ASCII case. Accents must match. The database stores Spotify's `account_id` when available and falls back to the public `id`.

The UI resolves the authorized Spotify profile through `GET https://api.spotify.com/v1/me`, accepting either its `account_id` or public `id` (the value in a `https://open.spotify.com/user/{id}` profile link). Configure either identifier in the user table; add the same value to `ADMIN_USERS` only for administrators. Do not use a display name or email. The trusted `POST /v1/users/spotify-auth` endpoint looks up only the configured identity; it never creates users, matches names, or merges profiles. Sessions are checked against the database on authenticated page loads and before issuing playback tokens.

Migration `0003` removes the Google identity columns and adds an empty, unique `spotify_id` column. It preserves user IDs, aliases, messages, reactions, and participation. Apply it and assign Spotify IDs through the protected API before enabling the updated UI. Google sessions no longer grant access. Google identities cannot be automatically converted to Spotify identities.

D1 can store one reaction per user per message. WhatsApp text exports currently provide no reaction events, so the existing import flow leaves reactions empty.

#### Chats and participants

Register a chat with `POST /v1/chats`, sending its `name`, `whatsappId`, and optionally its `spotifyPlaylistId`. Use the returned internal `id` as `chatId` when creating a message or uploading an export. List chats with `GET /v1/chats`, and read or update a chat at `/v1/chats/{chatId}`. Scheduled jobs are paused. In Admin → Chat updates, choose the chat and upload its extracted `.txt` file. The defaults are Europe/Brussels and day-first dates. Run **Sync tracks**, **Sync artists**, then **Sync playlist**. Keep the page open while metadata batches run. Each button works independently.

`GET /v1/chats/{chatId}/participants` lists users who have posted in that chat. D1 adds them as messages are inserted and retains their participation if they leave the group or their messages are deleted. The endpoint does not read the current WhatsApp roster.

The chat migration preserves existing `chatId` values and uses each as the initial name and WhatsApp ID. Update those values with `PATCH /v1/chats/{chatId}` if the original key was a label. Chat listing and participant listing support `limit` and the `after` cursor.

#### Upload a WhatsApp export

`POST /v1/messages/import` accepts a complete UTF-8 WhatsApp text export as multipart form data. Use the API token and send a `file` up to 2 MiB, a registered internal `chatId`, and the export's IANA `timeZone`, such as `Europe/Brussels`. Set `dateOrder` to `MDY` for month-first exports. It defaults to `DMY`. For an hour repeated when clocks go back, `overlap` chooses `earlier` (the default) or `later`. An invalid timestamp or a local time skipped when clocks go forward returns `422` before anything is written.

Use `POST /v1/exports/analyze` to preview a file. Use `POST /v1/messages/import` to save it to D1 so it appears in `GET /v1/messages`.

The import creates missing authors and skips duplicates by chat, resolved user, UTC timestamp, and message body. It returns a small JSON status such as `{"status":"completed","inserted":125,"duplicates":4}`. Apply the latest local D1 migration before using the endpoint. The upload form is available in Scalar under **Messages**.

## Web UI

Run `pnpm dev:ui` and open [http://127.0.0.1:8788](http://127.0.0.1:8788). This builds the UI SSR bundle and starts it through Wrangler so `.dev.vars` is available. Start the API separately with `pnpm dev:api` when local API access is needed.

The signed-in dashboard checks API health through server-side HTTP requests to `WHATSAPIFY_API_URL`. It uses Tailwind CSS and shadcn/ui with Base UI primitives.

To deploy the UI separately, deploy the API Worker first, then set `WHATSAPIFY_API_URL` to its HTTPS URL before deploying the UI.

### Spotify sign-in and playback

Create a Spotify developer application with Web API and Web Playback SDK enabled. Register `http://127.0.0.1:8788/auth/spotify/callback` as its redirect URI. Open the UI at `127.0.0.1` too. Copy `packages/ui/.dev.vars.example` to `.dev.vars` and fill in `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_REDIRECT_URI`, and `SESSION_SECRET` (at least 32 characters; generate with `openssl rand -hex 32`). Retain `WHATSAPIFY_API_URL`, `API_TOKEN`, and `REWIND_CHAT_ID`. `ADMIN_USERS` is a comma-separated list of Spotify account IDs, each also configured on an authorized user row. Restart the dev server after changing variables.

For deployment, register the UI's exact HTTPS callback URL and set it as `SPOTIFY_REDIRECT_URI`. Set `SPOTIFY_CLIENT_SECRET`, `SESSION_SECRET`, and `API_TOKEN` as Worker secrets. The UI's per-listener OAuth connection is separate from the API Worker's existing playlist-management credentials; keep those API settings.

Login uses state and PKCE. Refresh tokens are encrypted inside the signed HttpOnly session cookie, and only short-lived access tokens reach the browser through a same-origin POST endpoint. Browser playback requires Spotify Premium and access to your Spotify developer app. The requested scopes are `streaming`, `user-read-email`, `user-read-private`, and `user-modify-playback-state`. Spotify's current developer access limits also apply.

The dashboard includes a compact playlist embed and a custom player; clicking track titles or Play starts playback on the website. The rewind shares the custom player across its panels. Panels can call `useSpotifyPlayback().play(spotifyUriOrUrl)` to select a track, album, or playlist. No panel soundtrack is selected yet. Playback must first be enabled by a user gesture in browsers that block autoplay; Premium, connection, and playback errors appear in the player.

### Admin workspace

Administrators configured in `ADMIN_USERS` can use `/admin` to create users, edit their display name and Spotify ID, and link provisional message profiles. Setting a Spotify ID grants sign-in access; clearing it revokes access. Linking a message profile permanently transfers its messages, aliases, reactions, and chat participation into the selected user, and requires confirmation that both profiles belong to the same person. Profiles already linked to Spotify cannot be merged away.

Playlist management shows each chat's Spotify playlist, live playlist size, unique shared tracks, and tracks waiting to be added. Administrators can change or clear the playlist ID and synchronize immediately. Counts load independently of the user list and can be refreshed. Failed Spotify reads display unavailable counts, not zero. Sync history is recorded in KV for each chat/playlist pair, for both manual and scheduled runs; historical runs before this change have no recorded timestamp. The last successful sync describes Whatsapify's synchronization, not the last external edit in Spotify.

The API adds `POST /v1/users` for user creation and `GET /v1/chats/{chatId}/playlist` for playlist status. Both require the API bearer token. All admin page actions also require an authenticated administrator session and a same-origin request.
