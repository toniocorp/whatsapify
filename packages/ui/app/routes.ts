import { type RouteConfig, index, route } from '@react-router/dev/routes';

export default [
  index('routes/_index.tsx'),
  route('auth/google', 'routes/auth.google.ts'),
  route('auth/google/callback', 'routes/auth.google_.callback.ts'),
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
  route('dashboard', 'routes/dashboard.tsx'),
  route('admin', 'routes/admin.tsx'),
  route('logout', 'routes/logout.ts'),
] satisfies RouteConfig;
