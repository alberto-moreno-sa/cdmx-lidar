import { cx } from "../cx";
import { useHover, useLandmarks, useViewerActive } from "./ciudadStore";
import {
  LABELS_ID,
  LABEL_ATTR,
  formatFloors,
  formatHeight,
  formatPublished,
} from "./landmarks";

const PILL =
  "rounded-sm bg-[#05070a]/80 px-1.5 py-0.5 font-mono text-[10px] uppercase leading-tight tracking-[0.1em] backdrop-blur-[2px] sm:text-[11px]";

/** Rendered once; CityCanvas positions them by LABEL_ATTR every frame. */
export const LandmarkLabels = () => {
  const landmarks = useLandmarks();
  const hover = useHover();
  const active = useViewerActive();
  return (
    <div
      id={LABELS_ID}
      aria-hidden="true"
      className={cx(
        "pointer-events-none absolute inset-0 transition-opacity duration-500",
        active ? "opacity-100" : "opacity-0",
      )}
    >
      {landmarks.map((l) => (
        <div
          key={l.id}
          {...{ [LABEL_ATTR]: l.id }}
          className="absolute left-0 top-0 flex items-start gap-1.5 opacity-0 will-change-transform data-[flip]:flex-row-reverse data-[flip]:text-right"
        >
          <span className="mt-[3px] block h-1.5 w-1.5 shrink-0 rounded-full bg-accent shadow-[0_0_8px_rgba(102,217,237,0.9)]" />
          <span className={cx(PILL, "flex flex-col gap-px text-text-primary")}>
            {l.kind === "monument" ? (
              <>
                <span className="text-accent sm:hidden">{l.short}</span>
                <span className="text-accent max-sm:hidden">{l.name}</span>
                <span className="text-text-muted max-sm:hidden">{l.note}</span>
              </>
            ) : (
              <>
                <span className="text-accent">{l.name}</span>
                <span className="flex flex-col text-text-muted sm:flex-row sm:gap-1">
                  <span>{formatHeight(l.measured)} measured</span>
                  <span className="max-sm:hidden">·</span>
                  <span>{formatPublished(l.published)} published</span>
                </span>
              </>
            )}
          </span>
        </div>
      ))}
      {hover ? (
        <div
          className="absolute left-0 top-0"
          style={{
            transform: `translate3d(${hover.x + 14}px, ${hover.y + 14}px, 0)`,
          }}
        >
          <span className={cx(PILL, "flex flex-col gap-px text-text-primary")}>
            {hover.name ? (
              <span className="text-accent">{hover.name}</span>
            ) : null}
            <span>
              {formatHeight(hover.h)} · {formatFloors(hover.h)}
            </span>
            <span className="text-text-muted">
              {Math.round(hover.a).toLocaleString("en-US")} m²
              {hover.use ? ` · ${hover.use}` : ""}
            </span>
          </span>
        </div>
      ) : null}
    </div>
  );
};
