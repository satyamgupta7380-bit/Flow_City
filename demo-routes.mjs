import graph from "./demo-roads.json" with { type: "json" };
import { places } from "./engine.mjs";
import { projectSample, defaultPair } from "./locations.mjs";
export function sample(from, to, phase = 0) {
  const a = graph.names.indexOf(from),
    b = graph.names.indexOf(to);
  if (a < 0 || b < 0 || a === b)
    throw Error("Choose two different sample locations");
  const paths = graph.paths[Math.min(a, b) + "-" + Math.max(a, b)];
  const baseDistance =
    graph.paths[
      defaultPair.map((name) => graph.names.indexOf(name)).join("-")
    ][0][0];
  const factor = paths[0][0] / baseDistance;
  return paths.map(([km, refs], i) => {
    const points = refs.map((idx) => projectSample(graph.points[idx]));
    if (a > b) points.reverse();
    return {
      pts: [places[from], ...points, places[to]].filter(
        (p, k, all) => !k || p[0] !== all[k - 1][0] || p[1] !== all[k - 1][1],
      ),
      name: "Demo route " + (i + 1),
      km,
      min: Math.max(
        1,
        Math.ceil(([24, 29, 32][i] + (phase && i === 0 ? 10 : 0)) * factor),
      ),
      base: Math.max(1, Math.ceil([18, 26, 19][i] * factor)),
    };
  });
}
