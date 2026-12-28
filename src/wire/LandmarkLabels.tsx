import { cx } from "../cx";
import { useHover, useLandmarks, useViewer } from "./ciudadStore";
import {
  LABELS_ID,
  LABEL_ATTR,
  formatHeight,
  formatPublished,
} from "./landmarks";

/** Typical Mexico City floor-to-floor, for the derived floor count. */
const FLOOR_M = 3.2;

const PILL =
  "rounded-sm bg-[#05070a]/80 px-1.5 py-0.5 font-mono text-[10px] uppercase leading-tight tracking-[0.1em] backdrop-blur-[2px] sm:text-[11px]";

/**
 * The viewer's readouts, in a fixed layer over the stage.
 *
 * The towers' labels are rendered here once, one element a landmark found in
 * the tiles (or placed by hand: the monuments, which print their note in
 * place of the heights), and CityCanvas moves them every frame to where the
 * roof projects (by LABEL_ATTR), hiding the ones that would collide or sit too
 * far, and flipping one to the left of its roof (`data-flip`) when the
 * frame's edge is in the way. The hover readout follows the cursor at the pixel the canvas picked
 * at. useVeilHole clips this layer to the frame, so nothing shows outside
 * it, and the layer only fades in while the viewer has the camera.
 */
export const LandmarkLabels = () => {
  const landmarks = useLandmarks();
  const hover = useHover();
  const viewer = useViewer();
  return (
    <div
      id={LABELS_ID}
      aria-hidden="true"
      className={cx(
        "pointer-events-none absolute inset-0 transition-opacity duration-500",
        viewer.active ? "opacity-100" : "opacity-0",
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
              // On a phone the frame is too narrow for the full name beside
              // the column: the short one, and the note goes.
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
              {formatHeight(hover.h)} · ~
              {Math.max(1, Math.round(hover.h / FLOOR_M))} pisos
            </span>
            <span className="text-text-muted">
              {Math.round(hover.a).toLocaleString("es-MX")} m²
              {hover.use ? ` · ${hover.use}` : ""}
            </span>
          </span>
        </div>
      ) : null}
    </div>
  );
};
