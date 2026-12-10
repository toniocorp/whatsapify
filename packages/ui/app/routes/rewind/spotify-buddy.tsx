import { useLocation, useNavigate, useOutletContext } from 'react-router';

import { RewindGradient } from '@/components/ui/rewind-gradient';
import { Panel } from '@/components/panel';
import { fade } from '@/components/panel-transitions';
import type { RewindRouteContext } from '@/components/rewind/rewind-route-context';

export default function SpotifyBuddyRoute() {
  const { rewind } = useOutletContext<RewindRouteContext>();
  const navigate = useNavigate();
  const location = useLocation();
  const background = () => <RewindGradient colors={['#7d8fe8', '#a7b3ff', '#d7a1ee']} seed={10} />;

  return (
    <Panel
      id="buddy"
      background={background}
      delays={[2600]}
      onComplete={() =>
        navigate({ pathname: '/rewind/finish', search: location.search }, { viewTransition: true })
      }
    >
      <Panel.Stage>
        <h1 className="mt-3 max-w-[52rem] title text-balance">
          There is someone in the chat
          <br />
          that really likes what you post
        </h1>
        <p className="mt-4 subtitle text-muted-foreground">
          Your music taste found a kindred spirit.
        </p>
      </Panel.Stage>
      <Panel.Stage transition={fade}>
        <h2 className="mt-3 max-w-[52rem] label text-balance">
          {rewind.buddy?.name ?? 'Someone special'}
        </h2>
        <p className="mt-4 subtitle text-muted-foreground">
          That&apos;s your Spotify buddy.
        </p>
      </Panel.Stage>
    </Panel>
  );
}
