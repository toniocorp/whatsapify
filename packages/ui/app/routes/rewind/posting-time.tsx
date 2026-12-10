import { useLocation, useNavigate, useOutletContext } from "react-router";

import { Panel } from "@/components/panel";
import { fade } from "@/components/panel-transitions";
import type { RewindRouteContext } from "@/components/rewind/rewind-route-context";
import { RewindGradient } from "@/components/ui/rewind-gradient";

export default function PostingTimeRoute() {
  const { rewind } = useOutletContext<RewindRouteContext>();
  const navigate = useNavigate();
  const location = useLocation();
  const background = () => (
    <RewindGradient colors={["#4f8fc2", "#86c9ee", "#93df8c"]} seed={6} />
  );

  return (
    <Panel
      id="time"
      background={background}
      delays={[4200, 2200, 1000, 500]}
      onComplete={() =>
        navigate(
          { pathname: "/rewind/genres", search: location.search },
          { viewTransition: true },
        )
      }
    >
      <Panel.Stage>
        <h1 className="mt-3 max-w-208 title text-balance">
          You have your habits when it comes to post messages on the chat
        </h1>
        <p className="mt-4 subtitle text-muted-foreground">We all do</p>
      </Panel.Stage>
      <Panel.Stage keepOnScreen>
        <h1 className="mt-3 max-w-208 title text-balance">You are an</h1>
      </Panel.Stage>
      <Panel.Stage keepOnScreen>
        <h1 className="mt-3 label text-balance">
          {rewind.user.postingPeriod}&nbsp;poster!
        </h1>
        <p className="mt-4 subtitle text-muted-foreground">
          Your messages have a rhythm of their own.
        </p>
      </Panel.Stage>
      <Panel.Stage transition={fade} keepOnScreen>
        <h2 className="mt-3 max-w-208 title text-balance">
          You usually post around{" "}
          <span className="text-(--rewind-accent)">
            {rewind.user.averagePostingTime}
          </span>
        </h2>
      </Panel.Stage>
      <Panel.Stage transition={fade}>
        <h3 className="mt-3 max-w-208 subtitle text-balance">
          while the chat has other habits
        </h3>
        <div className="mt-8 grid w-[min(100%,42rem)] grid-cols-3 gap-[0.6rem]">
          <span className="border-t border-[color-mix(in_srgb,var(--rewind-accent)_50%,transparent)] pt-[0.8rem] text-[0.85rem]">
            <b className="block text-3xl text-(--rewind-accent)">
              {rewind.posting.earlyBird}&nbsp;
              <span className="emoji" aria-hidden="true">
                🌤️
              </span>
            </b>{" "}
            early birds
            <br />
            <small className="text-[0.7rem]">6am–10am</small>
          </span>
          <span className="border-t border-[color-mix(in_srgb,var(--rewind-accent)_50%,transparent)] pt-[0.8rem] text-[0.85rem]">
            <b className="block text-3xl text-(--rewind-accent)">
              {rewind.posting.noon}&nbsp;
              <span className="emoji" aria-hidden="true">
                😎
              </span>
            </b>{" "}
            noon posters
            <br />
            <small className="text-[0.7rem]">10am–6pm</small>
          </span>
          <span className="border-t border-[color-mix(in_srgb,var(--rewind-accent)_50%,transparent)] pt-[0.8rem] text-[0.85rem]">
            <b className="block text-3xl text-(--rewind-accent)">
              {rewind.posting.lateOwl}&nbsp;
              <span className="emoji" aria-hidden="true">
                🦉
              </span>
            </b>{" "}
            late owls
            <br />
            <small className="text-[0.7rem]">6pm–6am</small>
          </span>
        </div>
      </Panel.Stage>
    </Panel>
  );
}
