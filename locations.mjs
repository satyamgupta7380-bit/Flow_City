import master from "./indore.json" with { type: "json" };
import { cityName, inside, center } from "./location.mjs";
export { master };
const names = [...master.junctions, ...master.hospitals, ...master.roads];
const clean = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const entries = new Map(
  names.flatMap((x) =>
    [x.name, x.osmName, ...x.aliases].map((n) => [clean(n), x]),
  ),
);
export function lookup(s) {
  if (typeof s !== "string") return;
  const [key, city] = s.split(",");
  if (city && clean(city) !== clean(cityName)) return;
  return entries.get(clean(key))?.point;
}
export function localSuggestions(s) {
  const query = clean(s.split(",")[0]);
  if (!query) return [];
  return [
    ...new Set(
      [...entries]
        .filter(([k, v]) => k.includes(query) && inside(v.point))
        .map(([, v]) => v.name + ", " + cityName),
    ),
  ].slice(0, 5);
}
export function localHospitals([lat, lng] = center) {
  const distance = ([a, b]) =>
    111 * Math.hypot(a - lat, (b - lng) * Math.cos((lat * Math.PI) / 180));
  return master.hospitals
    .map(({ name, point }) => ({
      name,
      point,
      address: cityName,
      source: "OpenStreetMap",
      distance: distance(point),
      url: "https://www.google.com/maps/search/?api=1&query=" + point.join(","),
    }))
    .filter((x) => x.distance <= 10)
    .sort((a, b) => a.distance - b.distance);
}
export const projectSample = ([lat, lng]) => [
  500 + (lng - center[1]) * 7000,
  360 + (center[0] - lat) * 7600,
];
export const defaultPair = master.corridors[0];
