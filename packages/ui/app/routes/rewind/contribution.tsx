import { type ComponentProps, useEffect, useState } from "react";
import { useLocation, useNavigate, useOutletContext } from "react-router";

import { RewindGradient } from "@/components/ui/rewind-gradient";
import { Panel } from "@/components/panel";
import { fade, slide } from "@/components/panel-transitions";
import { RankingRows } from "@/components/rewind/rewind-content";
import type { RewindRouteContext } from "@/components/rewind/rewind-route-context";
import { cn } from "@/lib/utils";

type ContributionCounterProps = { target: number } & ComponentProps<"p">;

function ContributionCounter({
  target,
  className,
  ...rest
}: ContributionCounterProps) {
  const [count, setCount] = useState(() => {
    if (typeof window === "undefined") return 0;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? target
      : 0;
  });

  useEffect(() => {
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reducedMotion || target === 0) return;

    const duration = 1800;
    const start = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const progress = Math.min((now - start) / duration, 1);
      const easedProgress = 1 - (1 - progress) ** 3;
      setCount(Math.round(target * easedProgress));

      if (progress < 1) frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return (
    <p {...rest} className={cn("block label normal-nums", className)}>
      {count.toLocaleString()}
    </p>
  );
}

export default function ContributionRoute() {
  const { rewind } = useOutletContext<RewindRouteContext>();
  const navigate = useNavigate();
  const location = useLocation();
  const background = () => (
    <RewindGradient colors={["#d7ad52", "#93df8c", "#f0d98a"]} seed={2} />
  );

  return (
    <Panel
      id="contributors"
      background={background}
      delays={[4200, 500]}
      transition={slide}
      onComplete={() =>
        navigate(
          { pathname: "/rewind/artist", search: location.search },
          { viewTransition: true },
        )
      }
    >
      <Panel.Stage keepOnScreen>
        <h1 className="mt-3 max-w-208 title text-balance">
          You contributed a lot this year!
        </h1>
        <span className="flex items-baseline gap-2">
          <ContributionCounter
            target={rewind.user.tracks}
            className="min-w-[140px]"
          />
          <p className="title">tracks</p>
        </span>
      </Panel.Stage>
      <Panel.Stage transition={fade} transitionTime={2} keepOnScreen>
        <h2 className="mt-3 max-w-208 subtitle text-balance">
          You are&nbsp;
          <span className="text-(--rewind-accent)">
            top {rewind.rank.position || "—"}
          </span>
          &nbsp; contributor!
        </h2>
        <p className="mt-1 subtitle text-muted-foreground">
          Channel would not be the same without you...
        </p>
      </Panel.Stage>
      <Panel.Stage transition={slide} transitionTime={2}>
        <RankingRows
          rows={rewind.ladder}
          highlight={rewind.user.name}
          valueKey="tracks"
        />
      </Panel.Stage>
    </Panel>
  );
}
