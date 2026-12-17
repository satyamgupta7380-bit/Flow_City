import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { master, lookup } from "./locations.mjs";
import { cityName, inside } from "./location.mjs";
export const roads = master.corridors.map(([a, b], i) => ({
  junctionId: a,
  roadSegmentId: "R" + (i + 1),
  route: a + " → " + b,
}));
export function seedCity(db, manual = false) {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS city_locations(kind TEXT,osm TEXT,name TEXT,lat REAL,lng REAL,PRIMARY KEY(kind,osm));
 CREATE TABLE IF NOT EXISTS cameras(id TEXT PRIMARY KEY,name TEXT,sourceType TEXT,sourceUrl TEXT,junctionId TEXT,roadSegmentId TEXT,lat REAL,lng REAL,status TEXT,lastProcessedAt INTEGER);`);
    const fresh = !db.prepare("select 1 from city_locations limit 1").get();
    const upsert = db.prepare(
      "INSERT INTO city_locations VALUES(?,?,?,?,?) ON CONFLICT(kind,osm) DO UPDATE SET name=excluded.name,lat=excluded.lat,lng=excluded.lng",
    );
    for (const kind of ["junctions", "roads", "hospitals"]) {
      for (const { name, point, osm } of master[kind]) {
        if (!inside(point))
          throw Error("Outside configured map bounds: " + name);
        upsert.run(kind, osm, name, ...point);
      }
    }
    if (fresh || manual) {
      const add = db.prepare(
        "INSERT OR IGNORE INTO cameras VALUES(?,?,?,?,?,?,?,?,?,?)",
      );
      for (const r of roads)
        add.run(
          "upload-" + r.roadSegmentId,
          r.junctionId + " uploads",
          "uploaded_video",
          null,
          r.junctionId,
          r.roadSegmentId,
          ...lookup(r.junctionId),
          "idle",
          null,
        );
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const db = new DatabaseSync(process.env.FLOWCITY_DB || "flowcity.sqlite");
  seedCity(db, true);
  console.log(
    cityName,
    db
      .prepare("select kind,count(*) n from city_locations group by kind")
      .all(),
    db.prepare("select count(*) sources from cameras").get(),
  );
  db.close();
}
