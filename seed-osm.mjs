// Rebuild the versioned location catalogue and local map from an OSM extract.
import fs from "node:fs";
import { center, inside } from "./location.mjs";
const data = fs
  .readFileSync(process.argv[2], "utf8")
  .trim()
  .split("\n")
  .map((s) => JSON.parse(s));
const objects = new Map(data.map((r) => [r[1], r]));
// Preserve the reviewed Nominatim points unless a fresh query export is supplied.
const squarePoints = !process.argv[3]
  ? new Map(
      JSON.parse(fs.readFileSync("indore.json", "utf8"))
        .junctions.filter((x) => x.method === "Nominatim highway point")
        .map((x) => [Number(x.osm.split("/")[1]), x.point]),
    )
  : new Map(
      fs
        .readFileSync(process.argv[3], "utf8")
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s))
        .flatMap(([, rs]) => rs.map((r) => [r.osm_id, [+r.lat, +r.lon]])),
    );
const build = (entries) =>
  entries.map(([id, name, ...aliases]) => {
    const [type, , tags, points] = objects.get(id);
    const osmName = tags["name:en"] || tags.name;
    const point = [191943472, 191495034].includes(id)
      ? squarePoints.get(id)
      : points[0];
    if (!inside(point)) throw Error(name);
    return {
      name: name || osmName,
      aliases,
      point,
      osm: type + "/" + id,
      osmName,
      method:
        point === points[0]
          ? type === "node"
            ? "OSM node"
            : "First OSM way vertex"
          : "Nominatim highway point",
    };
  });
const junctions = build([
  [191943472, "Rajwada", "Rajwada Square"],
  [191495034, "Vijay Nagar Square", "Vijay Nagar"],
  [9469339488, "Palasia Square", "Palasia", "Palasiya"],
  [6051053901, "Bhawarkuan Square", "Bhawarkuan", "Bhanwarkuan"],
  [9469339491, "LIG Square", "LIG"],
  [9469339487],
  [11693037194, "Radisson Square"],
  [12771710532],
  [9469339484],
  [9469339490],
  [598631665, "Teen Imli Flyover", "Teen Imli"],
  [12980333505],
  [191943262, "Airport Road"],
  [191494982, "Super Corridor"],
  [2659656248],
  [12971860592],
  [9523836975],
  [9469339485],
  [12971860591],
  [191617846],
  [11693044269],
  [9520848863],
]);
const roads = build([
  [191972096, "AB Road", "Agra-Bombay Road"],
  [191494976, "MR-10", "MR10"],
  [191495016],
  [191494982],
  [191943262],
  [191775038],
  [191943414],
  [191943409],
  [191926801],
  [1026750467],
]);
const hospitals = build([
  [6207167686, "MY Hospital", "Maharaja Yeshwantrao Hospital"],
  [191997085, "Choithram Hospital"],
  [150514180],
  [191774908],
  [677243271],
  [6202661032, "Medanta"],
  [9504327575],
  [7016647053, "Aurobindo Hospital"],
  [1802056893],
  [6207062087],
]);
const corridors = [
  [0, 1],
  [2, 4],
  [3, 0],
  [5, 2],
  [6, 11],
  [7, 11],
  [8, 3],
  [9, 1],
  [10, 8],
  [11, 2],
  [12, 0],
  [13, 12],
  [14, 3],
  [15, 2],
  [16, 3],
  [17, 5],
  [18, 1],
  [19, 4],
  [20, 6],
  [21, 6],
].map((pair) => pair.map((i) => junctions[i].name));
const master = { junctions, roads, hospitals, corridors };
fs.writeFileSync("indore.json", JSON.stringify(master, null, 2) + "\n");
const rows = Object.entries({ junctions, roads, hospitals }).flatMap(
  ([kind, entries]) =>
    entries.map((r) =>
      [
        kind,
        r.name,
        r.point.join(", "),
        r.method,
        "[" + r.osmName + "](https://www.openstreetmap.org/" + r.osm + ")",
      ].join(" | "),
    ),
);
fs.writeFileSync(
  "OSM_SOURCES.md",
  "# Location evidence\n\n© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. [Madhya Pradesh extract](https://download.openstreetmap.fr/extracts/asia/india/) and Nominatim highway matches. Way vertices indicate a reference point on the feature, not a verified entrance.\n\nKind | Label | Latitude, longitude | Method | OpenStreetMap object\n---|---|---|---|---\n" +
    rows.join("\n") +
    "\n",
);
const layers = ["", "", ""];
const xy = ([lat, lng]) => [
  Math.round(500 + (lng - center[1]) * 7000),
  Math.round(360 + (center[0] - lat) * 7600),
];
for (const [type, , a, points] of data) {
  if (type !== "way" || !a.highway) continue;
  const i = /^(primary|trunk|motorway)/.test(a.highway)
    ? 2
    : /^(secondary|tertiary)/.test(a.highway)
      ? 1
      : /^(residential|unclassified)$/.test(a.highway)
        ? 0
        : -1;
  if (i < 0) continue;
  const p = points.map(xy);
  if (!p.some(([x, y]) => x >= -150 && x <= 1150 && y >= -150 && y <= 870))
    continue;
  layers[i] +=
    "M" + p.filter((a, j) => !j || String(a) !== String(p[j - 1])).join(" ");
}
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 720" preserveAspectRatio="xMidYMid slice"><title>Street network · © OpenStreetMap contributors</title><rect width="100%" height="100%" fill="#e3e9e8"/><g fill="none" stroke-linejoin="round">' +
  layers
    .map(
      (d, i) =>
        '<path stroke="' +
        ["#f8faf9", "#ffffff", "#fff6d7"][i] +
        '" stroke-width="' +
        [1.25, 4, 7][i] +
        '" d="' +
        d +
        '"/>',
    )
    .join("") +
  "</g></svg>";
fs.writeFileSync("public/streets.svg", svg);
