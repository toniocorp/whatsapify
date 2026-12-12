import { useLocation, useNavigate, useOutletContext } from 'react-router';

import { GlassActionButton } from '@/components/liquid-glass';
import { Panel } from '@/components/panel';
import { fade } from '@/components/panel-transitions';
import { PlaylistVignette } from '@/components/rewind/music';
import type { RewindRouteContext } from '@/components/rewind/rewind-route-context';
import { Starfield } from '@/components/ui/starfield';

function RewindStarfield() {
  return (
    <Starfield
      className="absolute inset-0 z-0 size-full"
      fallback="radial-gradient(ellipse at 18% 30%, rgb(91 75 255 / 22%), transparent 42%), radial-gradient(ellipse at 82% 72%, rgb(35 144 243 / 20%), transparent 46%), #090a12"
      color="#f1f5ee"
      hazeColors={['#5b4bff', '#2390f3']}
    />
  );
}

export default function IntroRoute() {
  const { rewind } = useOutletContext<RewindRouteContext>();
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <Panel
      id="welcome"
      background={RewindStarfield}
      delays={[2600]}
      transition={fade}
      onComplete={() =>
        navigate(
          { pathname: '/rewind/contribution', search: location.search },
          { viewTransition: true },
        )
      }
    >
      <Panel.Stage keepOnScreen>
        <PlaylistVignette playlistId={rewind.playlistId} />
        <h1 className="mt-3 max-w-[52rem] title text-balance">
          What a busy year for
          <br />
          <b>{rewind.chatName}</b>!
        </h1>
        <p className="mt-6 text-xs font-bold tracking-[0.22em] uppercase opacity-[0.82]">
          {rewind.year} WhatsApp channel rewind
        </p>
        <GlassActionButton
          material="tinted"
          className="bg-primary text-primary-foreground mt-6"
          pendingLabel="Opening dashboard…"
          onAction={() => navigate('/dashboard', { viewTransition: true })}
        >
          Go to dashboard
        </GlassActionButton>
      </Panel.Stage>
    </Panel>
  );
}
