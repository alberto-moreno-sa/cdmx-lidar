import {
  useFlightPath,
  useLoadState,
  useStation,
  useTraffic,
  useViewer,
} from "./ciudadStore";
import { stationAt } from "./corridor";
import { KEEP_CLEAR_ATTR } from "./landmarks";
import { viewerPlace } from "./roam";
import { cx } from "../cx";
import { formatMetres } from "./geojson";

/** Stations in index.json; shown before the client has fetched it. */
const DEFAULT_STATION_COUNT = 50;

/**
 * Instrument readout in the top-right corner.
 *
 * The three fixed lines are the facts and render on the server. The live
 * lines below them — active station with its projected coordinates, tiles
 * streamed so far, and the traffic on the streets with its source — update
 * from the store and are hidden from assistive tech, where a counter ticking
 * over on every scroll would only be noise, and below `sm`, where six lines
 * of readout would reach the hero's own text. With `still` (StaticCity on the
 * stage) the stream line says so instead of counting tiles. The traffic is simulated over
 * OpenStreetMap's streets and the line says so; the city is measured, the
 * flow is not.
 */
const figure = (n: number): string => n.toLocaleString("en-US");
export const Hud = ({
  lines,
  still = false,
  className,
}: {
  /** The fixed lines at the top: the facts the consumer wants read first. */
  lines: readonly string[];
  still?: boolean;
  /**
   * Added after the readout's own classes. The page uses it to pin the
   * readout to the top of the hero on narrow screens (`max-lg:absolute`),
   * where it would otherwise sit over the text that scrolls under it.
   */
  className?: string;
}) => {
  const station = useStation();
  const path = useFlightPath();
  const load = useLoadState();
  const traffic = useTraffic();
  const viewer = useViewer();

  const count = path?.stations.length ?? DEFAULT_STATION_COUNT;
  // The station's own place or, with the viewer in hand, the camera's.
  const coords = !path
    ? null
    : viewer.active
      ? viewerPlace(viewer, path)
      : stationAt(station / Math.max(1, count - 1), path.stations);

  const streamLine = still
    ? "STILL VIEW · A CAPTURE OF THE LIVE VIEWER"
    : load.source === "sample"
      ? "DETERMINISTIC SAMPLE · 300 FOOTPRINTS"
      : load.source === "lidar"
        ? `TILES ${String(load.tiles).padStart(2, "0")} / ${load.total} · ${(load.bytes / 1e6).toFixed(1)} MB`
        : "TILES — / — · 0.0 MB";

  return (
    <aside
      {...{ [KEEP_CLEAR_ATTR]: "" }}
      aria-label="Corridor readout"
      className={cx(
        "pointer-events-none fixed right-4 top-12 z-20 max-w-[min(92vw,36rem)] text-balance text-right font-mono text-[9px] uppercase leading-relaxed tracking-[0.1em] text-accent/80 sm:right-6 sm:top-6 sm:text-[11px] sm:tracking-[0.14em]",
        className,
      )}
    >
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <p aria-hidden="true" className="mt-2 text-text-muted max-sm:hidden">
        STATION {String(station).padStart(2, "0")} / {count - 1}
        {coords
          ? ` · E ${formatMetres(coords[0])} · N ${formatMetres(coords[1])}`
          : ""}
      </p>
      <p aria-hidden="true" className="text-text-muted max-sm:hidden">
        {streamLine}
      </p>
      {traffic ? (
        <>
          <p aria-hidden="true" className="text-text-muted max-sm:hidden">
            SIMULATED TRAFFIC · {figure(traffic.vehicles)} VEHICLES ·{" "}
            {figure(traffic.people)} PEDESTRIANS
          </p>
          <p aria-hidden="true" className="text-text-muted max-sm:hidden">
            {Math.round(traffic.km)} KM OF STREETS © OPENSTREETMAP
          </p>
        </>
      ) : null}
    </aside>
  );
};
