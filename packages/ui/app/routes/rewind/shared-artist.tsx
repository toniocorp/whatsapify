import { MusicCue } from "@/components/rewind/music";
import { useLocation, useNavigate, useOutletContext } from "react-router";

import { Panel } from "@/components/panel";
import { fade } from "@/components/panel-transitions";
import { ArtistVignette, TrackRows } from "@/components/rewind/rewind-content";
import type { RewindRouteContext } from "@/components/rewind/rewind-route-context";
import { RewindGradient } from "@/components/ui/rewind-gradient";

export default function SharedArtistRoute() {
  const { rewind } = useOutletContext<RewindRouteContext>();
  const navigate = useNavigate();
  const location = useLocation();
  const sharedArtist = rewind.topArtists[0];
  const background = () => (
    <RewindGradient colors={["#9b5de5", "#f15bb5", "#00bbf9"]} seed={5} />
  );

  return (
    <Panel
      id="shared-artist"
      background={background}
      delays={[4200, 1000, 500]}
      onComplete={() =>
        navigate(
          { pathname: "/rewind/posting-time", search: location.search },
          { viewTransition: true },
        )
      }
    >
      <Panel.Stage>
        <h1 className="mt-3 max-w-208 title text-balance">
          The chat also has a preferred artist!
        </h1>
        <p className="mt-4 subtitle text-muted-foreground">
          How eclectic!
        </p>
      </Panel.Stage>
      <Panel.Stage keepOnScreen transition={fade}>
        <h2 className="mt-3 max-w-208 title text-balance">
          The most shared artist on the chat is
        </h2>
      </Panel.Stage>
      <Panel.Stage keepOnScreen transition={fade}>
        <MusicCue track={rewind.sharedArtistTracks[0]?.spotifyUrl ?? null} />
        <h2 className="mt-3 max-w-208 label text-balance">
          {sharedArtist?.name ?? "still a mystery"}!
        </h2>
        <p className="mt-4 subtitle text-muted-foreground">
          {sharedArtist?.count ?? 0} tracks were shared
        </p>
        {sharedArtist && <ArtistVignette imageUrl={sharedArtist.imageUrl} />}
      </Panel.Stage>
      <Panel.Stage transition={fade}>
        <TrackRows rows={rewind.sharedArtistTracks} />
      </Panel.Stage>
    </Panel>
  );
}
