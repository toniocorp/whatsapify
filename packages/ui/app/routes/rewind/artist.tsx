import { MusicCue, useArtistTrack } from "@/components/rewind/music";
import { useLocation, useNavigate, useOutletContext } from "react-router";

import { Panel } from "@/components/panel";
import { fade } from "@/components/panel-transitions";
import {
  ArtistVignette,
  RankingRows,
} from "@/components/rewind/rewind-content";
import type { RewindRouteContext } from "@/components/rewind/rewind-route-context";
import { RewindGradient } from "@/components/ui/rewind-gradient";

export default function ArtistRoute() {
  const { rewind } = useOutletContext<RewindRouteContext>();
  const navigate = useNavigate();
  const location = useLocation();
  const userTopArtist = rewind.userArtists[0];
  const track = useArtistTrack(userTopArtist?.spotifyUrl ?? null, rewind.userArtistTrackId);
  const artistPlacement = userTopArtist
    ? rewind.userArtists.findIndex(
        (artist) => artist.name === userTopArtist.name,
      )
    : -1;
  const background = () => (
    <RewindGradient colors={["#7c5aa8", "#d7a1ee", "#b980d8"]} seed={4} />
  );

  return (
    <Panel
      id="artists"
      background={background}
      delays={[4200, 1000, 500]}
      onComplete={() =>
        navigate(
          { pathname: "/rewind/shared-artist", search: location.search },
          { viewTransition: true },
        )
      }
    >
      <Panel.Stage>
        <h1 className="mt-3 max-w-208 title text-balance">
          You like to share an artist
          <br />
          in particular!
        </h1>
        <p className="mt-4 subtitle">
          Your shared soundtrack has a clear favorite.
        </p>
      </Panel.Stage>
      <Panel.Stage keepOnScreen transition={fade}>
        <h2 className="mt-3 max-w-208 title text-balance">
          The artist you shared the most is
        </h2>
      </Panel.Stage>
      <Panel.Stage keepOnScreen transition={fade}>
        <MusicCue track={track} />
        <h2 className="mt-3 max-w-208 label text-balance">
          {userTopArtist?.name ?? "still a mystery"}!
        </h2>
        <p className="mt-4 subtitle">
          You shared {userTopArtist?.count ?? 0} tracks, you must really love
          it!
        </p>
        {userTopArtist && <ArtistVignette imageUrl={userTopArtist.imageUrl} />}
      </Panel.Stage>
      <Panel.Stage transition={fade}>
        <p className="mt-4 subtitle">
          Here's the rest of your shared artist:
        </p>
        <RankingRows
          rows={rewind.userArtists}
          highlight={userTopArtist?.name}
        />
        {artistPlacement >= 10 && (
          <p className="mt-4 text-(--rewind-accent)">
            ··· {artistPlacement + 1}. {userTopArtist?.name}
          </p>
        )}
      </Panel.Stage>
    </Panel>
  );
}
