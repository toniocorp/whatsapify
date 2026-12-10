import { useLocation, useNavigate, useOutletContext } from "react-router";

import { RewindGradient } from "@/components/ui/rewind-gradient";
import { Panel } from "@/components/panel";
import { fade, slide } from "@/components/panel-transitions";
import { RankingRows } from "@/components/rewind/rewind-content";
import type { RewindRouteContext } from "@/components/rewind/rewind-route-context";

export default function GenresRoute() {
  const { rewind } = useOutletContext<RewindRouteContext>();
  const navigate = useNavigate();
  const location = useLocation();
  const background = () => (
    <RewindGradient colors={["#f0a86a", "#f7d27e", "#d7ad52"]} seed={8} />
  );

  return (
    <Panel
      id="genres"
      background={background}
      delays={[2200, 3200, 3600]}
      onComplete={() =>
        navigate(
          { pathname: "/rewind/spotify-buddy", search: location.search },
          { viewTransition: true },
        )
      }
    >
      <Panel.Stage>
        <h1 className="mt-3 max-w-208 title text-balance">
          You&apos;re very eclectic!
        </h1>
        <p className="mt-4 subtitle text-muted-foreground">
          You explore a little bit of everything.
        </p>
      </Panel.Stage>
      <Panel.Stage transition={fade} keepOnScreen>
        <h2 className="mt-3 max-w-208 title text-balance">
          But there is one style
          <br />
          that better defines your taste
        </h2>
      </Panel.Stage>
      <Panel.Stage keepOnScreen transition={fade}>
        <h2 className="mt-3 max-w-208 label text-balance capitalize">
          {rewind.user.topGenre}
        </h2>
        <p className="mt-4 subtitle text-muted-foreground">
          you eclectic pal
        </p>
      </Panel.Stage>
      <Panel.Stage transition={slide}>
        <RankingRows rows={rewind.genres} highlight={rewind.user.topGenre} />
      </Panel.Stage>
    </Panel>
  );
}
