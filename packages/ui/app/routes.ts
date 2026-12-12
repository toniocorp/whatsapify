import { type RouteConfig, index, layout, route } from '@react-router/dev/routes';

export default [
  index('routes/_index.tsx'),
  route('auth/spotify', 'routes/auth.spotify.ts'),
  route('auth/spotify/link', 'routes/auth.spotify_.link.tsx'),
  route('auth/spotify/callback', 'routes/auth.spotify_.callback.ts'),
  layout('routes/playback.tsx', [
    route('dashboard', 'routes/dashboard.tsx'),
    route('rewind', 'routes/rewind.tsx', [
      index('routes/rewind/index.tsx'),
      route('intro', 'routes/rewind/intro.tsx'),
      route('contribution', 'routes/rewind/contribution.tsx'),
      route('artist', 'routes/rewind/artist.tsx'),
      route('shared-artist', 'routes/rewind/shared-artist.tsx'),
      route('posting-time', 'routes/rewind/posting-time.tsx'),
      route('genres', 'routes/rewind/genres.tsx'),
      route('spotify-buddy', 'routes/rewind/spotify-buddy.tsx'),
      route('finish', 'routes/rewind/finish.tsx'),
    ]),
  ]),
  route('api/spotify-token', 'routes/api.spotify-token.ts'),
  route('admin', 'routes/admin.tsx'),
  route('logout', 'routes/logout.ts'),
] satisfies RouteConfig;
