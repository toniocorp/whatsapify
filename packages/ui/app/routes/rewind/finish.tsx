import { Link, useNavigate, useOutletContext } from "react-router";

import { SpotifyPlaylistButton } from "@/components/spotify-playlist-button";
import { RewindGradient } from "@/components/ui/rewind-gradient";
import { Panel } from "@/components/panel";
import { fade } from "@/components/panel-transitions";
import { GlassButton } from "@/components/liquid-glass";
import type { RewindRouteContext } from "@/components/rewind/rewind-route-context";

export default function FinishRoute() {
  const { rewind } = useOutletContext<RewindRouteContext>();
  const navigate = useNavigate();
  const background = () => (
    <RewindGradient colors={["#93df8c", "#d7ad52", "#f0f3b2"]} seed={12} />
  );

  return (
    <Panel
      id="finish"
      background={background}
      delays={[2800]}
      onComplete={() => navigate("/dashboard", { viewTransition: true })}
    >
      <Panel.Stage keepOnScreen>
        <h1 className="mt-3 max-w-208 title text-balance">
          {rewind.chatName} is lucky
          <br />
          to have you!
        </h1>
      </Panel.Stage>
      <Panel.Stage transition={fade}>
        <h2 className="mt-3 max-w-208 title text-balance">
          Keep posting, cool things to come!
        </h2>
        <p className="mt-4 subtitle text-muted-foreground">
          Discover the playlist
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <SpotifyPlaylistButton />
          {rewind.availableYears.map((year) => (
            <GlassButton key={year} asChild material="clear" size="md">
              <Link to={`/rewind?year=${year}`}>See {year} rewind</Link>
            </GlassButton>
          ))}
          <GlassButton asChild material="clear" size="md">
            <Link to="/dashboard">Go to dashboard</Link>
          </GlassButton>
        </div>
      </Panel.Stage>
    </Panel>
  );
}
