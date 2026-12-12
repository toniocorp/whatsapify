import { Outlet } from 'react-router';

import { SpotifyPlayerProvider } from '@/components/spotify-player';

// Keep one Connect device registered while navigating between Rewind and Dashboard.
export default function PlaybackLayout() {
  return (
    <SpotifyPlayerProvider>
      <Outlet />
    </SpotifyPlayerProvider>
  );
}
