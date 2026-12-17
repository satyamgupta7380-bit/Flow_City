export function bestTime(f) {
  const scores = f.slice(0, 3);
  return ["now", "in 1 hour", "in 2 hours"][
    scores.indexOf(Math.min(...scores))
  ];
}
