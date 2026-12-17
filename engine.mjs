import { master, projectSample } from "./locations.mjs";
export const places = Object.fromEntries(
  [...master.junctions, ...master.hospitals, ...master.roads].map((x) => [
    x.name,
    projectSample(x.point),
  ]),
);
export const corridors = master.corridors.slice(0, 5);
export const demoAlerts = [
  {
    name: "Accident · " + master.junctions[4].name,
    detail: "Simulated traffic delay",
    point: places[master.junctions[4].name],
  },
  {
    name: "Road closure · " + master.junctions[7].name,
    detail: "Sample maintenance notice",
    point: places[master.junctions[7].name],
  },
  {
    name: "Heavy traffic · " + master.junctions[10].name,
    detail: "Simulated queue at the flyover",
    point: places[master.junctions[10].name],
  },
];
export function rank(routes, incidents = [], profile) {
  for (let r of routes) {
    r.delay = Math.max(0, r.min - r.base);
    r.score = Math.min(100, Math.round((100 * r.delay) / r.min));
    r.fuel = profile
      ? r.km / profile.mileage
      : +(r.km / 14 + r.delay * 0.009).toFixed(2);
    r.risk =
      r.score +
      incidents.filter((a) =>
        r.pts.some(
          (p) =>
            Math.hypot(p[0] - a.point[0], p[1] - a.point[1]) <
            (r.live ? 0.003 : 35),
        ),
      ).length *
        20;
  }
  return ["min", "risk", "fuel"].map((field, i) => ({
    ...routes.reduce((a, b) => (a[field] <= b[field] ? a : b)),
    id: i,
  }));
}
export function decode(poly) {
  let pos = 0,
    x = 0,
    y = 0,
    points = [];
  function read() {
    let n = 0,
      s = 0,
      b;
    do {
      b = poly.charCodeAt(pos++) - 63;
      n |= (b & 31) << s;
      s += 5;
    } while (b >= 32);
    return n & 1 ? ~(n >> 1) : n >> 1;
  }
  while (pos < poly.length) {
    x += read();
    y += read();
    points.push([x / 1e5, y / 1e5]);
  }
  return points;
}
