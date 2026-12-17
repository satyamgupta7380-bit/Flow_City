// Short road segments in local metres. Demo points use illustration coordinates.
function vector(a, b, demo) {
  const x = b[1] - a[1],
    y = b[0] - a[0];
  return demo
    ? [x, y]
    : [x * 111320 * Math.cos((a[0] * Math.PI) / 180), y * 111320];
}
export const distance = (a, b, demo) => Math.hypot(...vector(a, b, demo));
export function track(points, demo = false) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++)
    lengths.push(lengths[i - 1] + distance(points[i - 1], points[i], demo));
  const total = lengths.at(-1) || 1;
  function interpolate(i, t) {
    return points[i - 1].map((v, j) => v + (points[i][j] - v) * t);
  }
  function at(f) {
    const target = f * total;
    const i = lengths.findIndex((v, i) => i > 0 && v >= target);
    return i < 0
      ? points.at(-1)
      : interpolate(
          i,
          (target - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1),
        );
  }
  function nearest(point) {
    let best = { gap: Infinity, f: 0 };
    for (let i = 1; i < points.length; i++) {
      const [x, y] = vector(points[i - 1], points[i], demo),
        [a, b] = vector(points[i - 1], point, demo);
      const t = Math.min(
        1,
        Math.max(0, (a * x + b * y) / (x * x + y * y || 1)),
      );
      const gap = Math.hypot(a - t * x, b - t * y);
      if (gap < best.gap)
        best = {
          gap,
          f: (lengths[i - 1] + t * (lengths[i] - lengths[i - 1])) / total,
        };
    }
    return best;
  }
  return { at, nearest };
}
