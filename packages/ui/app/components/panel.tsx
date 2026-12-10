import type {
  CSSProperties,
  ComponentType,
  HTMLAttributes,
  ReactElement,
  ReactNode,
} from "react";
import { Children, isValidElement, useEffect, useState } from "react";

import { fade } from "./panel-transitions";
import type { PanelTransition } from "./panel-transitions";

export type PanelStageProps = {
  children?: ReactNode;
  keepOnScreen?: boolean;
  transition?: PanelTransition;
  transitionTime?: number;
};

function PanelStage({ children }: PanelStageProps) {
  return children;
}

export type PanelProps = {
  children: ReactNode;
  id: string;
  background: ComponentType;
  delays: number[];
  onComplete?: () => void;
  transition?: PanelTransition;
  transitionTime?: number;
} & Omit<HTMLAttributes<HTMLElement>, "children">;

export function Panel({
  children,
  id,
  background: Background,
  delays,
  onComplete,
  transition = fade,
  transitionTime = 0.7,
  className = "",
  ...rest
}: PanelProps) {
  const stages = Children.toArray(children).filter(
    (child): child is ReactElement<PanelStageProps> =>
      isValidElement(child) && child.type === PanelStage,
  );
  const [activeStage, setActiveStage] = useState(0);
  const delay = delays[Math.min(activeStage, delays.length - 1)] ?? 2800;

  useEffect(() => {
    if (activeStage >= stages.length - 1) return;
    const timer = window.setTimeout(
      () => setActiveStage((current) => current + 1),
      delay,
    );
    return () => window.clearTimeout(timer);
  }, [activeStage, delay, stages.length]);

  const advance = () => {
    if (activeStage < stages.length - 1) {
      setActiveStage((current) => current + 1);
      return;
    }
    onComplete?.();
  };

  let firstVisibleStage = activeStage;
  while (
    firstVisibleStage > 0 &&
    stages[firstVisibleStage - 1].props.keepOnScreen
  ) {
    firstVisibleStage -= 1;
  }

  const style = {
    "--panel-transition-time": `${transitionTime}s`,
  } as CSSProperties;

  return (
    <main
      {...rest}
      className={`relative isolate min-h-svh cursor-pointer overflow-x-hidden overflow-y-visible motion-reduce:animate-none ${className}`}
      style={{
        ...style,
        animationName: `panel-${transition.name}-in`,
        animationDuration: "var(--panel-transition-time)",
        animationTimingFunction: "ease",
        animationFillMode: "both",
        ...rest.style,
      }}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a,button"))
          return;
        advance();
      }}
    >
      <div
        className="pointer-events-none absolute inset-0 z-0"
        aria-hidden="true"
      >
        <Background />
      </div>
      <section
        className="relative isolate flex min-h-svh w-full overflow-visible [--rewind-accent:#93df8c]"
        aria-label={id}
      >
        <div className="relative z-1 flex flex-1 flex-col justify-start px-[clamp(2rem,8vw,7rem)] pt-[clamp(6rem,22svh,14rem)] pb-[clamp(2rem,8vw,7rem)]">
          <div className="relative z-1 pb-[clamp(4rem,10vh,8rem)]">
            <div
              className="flex min-h-48 animate-[rewind-rise_0.7s_ease_both] flex-col justify-start motion-reduce:animate-none"
              aria-live="polite"
            >
              {stages
                .slice(firstVisibleStage, activeStage + 1)
                .map((stage, offset) => {
                  const stageIndex = firstVisibleStage + offset;
                  const stageProps = stage.props;
                  const stageTransition = stageProps.transition ?? fade;
                  const stageStyle = {
                    "--panel-stage-transition-time": `${stageProps.transitionTime ?? transitionTime}s`,
                  } as CSSProperties;
                  return (
                    <div
                      className="motion-reduce:animate-none"
                      key={stageIndex}
                      style={{
                        ...stageStyle,
                        animationName: `panel-stage-${stageTransition.name}-in`,
                        animationDuration: "var(--panel-stage-transition-time)",
                        animationTimingFunction: "ease",
                        animationFillMode: "both",
                      }}
                    >
                      {stageProps.children}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

Panel.Stage = PanelStage;
