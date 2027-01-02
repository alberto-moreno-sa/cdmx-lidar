/**
 * Stills of station 00, for browsers that can't draw the city. See
 * "Regenerating the stills" in the README.
 */
import { cityDataUrl } from "../data";

const LANDSCAPE = [1000, 1600, 2400] as const;
const PORTRAIT = [720, 1080] as const;
const src = (w: number) => cityDataUrl(`still-${w}.webp`);
const portraitSrc = (w: number) => cityDataUrl(`still-portrait-${w}.webp`);
const set = (widths: readonly number[], url: (w: number) => string) =>
  widths.map((w) => `${url(w)} ${w}w`).join(", ");

export const StaticCity = () => (
  <picture>
    <source
      media="(orientation: portrait)"
      srcSet={set(PORTRAIT, portraitSrc)}
      sizes="100vw"
    />
    <img
      src={src(1600)}
      srcSet={set(LANDSCAPE, src)}
      sizes="100vw"
      alt=""
      decoding="async"
      className="absolute inset-0 h-full w-full object-cover object-[72%_50%]"
    />
  </picture>
);
