export interface HeroPointProperties {
  name: string;
  role: string;
  buildings_measured: number;
  city_size_mb: number;
}

export interface HeroPoint {
  type: "Feature";
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: HeroPointProperties;
}

/** The Ángel de la Independencia. */
export const HERO_COORDS = { lat: 19.427, lon: -99.1676 } as const;

export const heroPoint = (
  who: Partial<Pick<HeroPointProperties, "name" | "role">> = {},
): HeroPoint => ({
  type: "Feature",
  geometry: {
    type: "Point",
    // [lon, lat], RFC 7946
    coordinates: [HERO_COORDS.lon, HERO_COORDS.lat],
  },
  properties: {
    name: who.name ?? "Alberto Moreno",
    role: who.role ?? "Senior Software Engineer, Design Systems & Applied AI",
    buildings_measured: 12414,
    city_size_mb: 3.9,
  },
});

/** `19.4270° N, 99.1676° W` */
export const formatCoords = (lat: number, lon: number): string => {
  const ns = lat < 0 ? "S" : "N";
  const ew = lon < 0 ? "W" : "E";
  return `${Math.abs(lat).toFixed(4)}° ${ns}, ${Math.abs(lon).toFixed(4)}° ${ew}`;
};

/** `2 148 735` */
export const formatMetres = (v: number): string =>
  String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
