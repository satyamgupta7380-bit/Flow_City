import { cityName } from "./location.mjs";
import { localHospitals } from "./locations.mjs";
import { teams, cleanTeam } from "./teams.mjs";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { demoAlerts } from "./engine.mjs";
import * as services from "./providers.mjs";

const minute = 60000,
  day = 1440 * minute;
const text = (v, n = 160) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";
const validPoint = (p) =>
  Array.isArray(p) &&
  p.length === 2 &&
  p.every(Number.isFinite) &&
  Math.abs(p[0]) <= 90 &&
  Math.abs(p[1]) <= 180;
const invalid = (res) =>
  res.status(400).json({ error: "Check the details and try again." });
const baseline = {
  vehicle: "Petrol",
  mode: "Car",
  preference: 0,
  timer: 0,
  stopMinutes: 10,
  medical: "",
  mileage: 14,
  price: 100,
  co2: 2.31,
  places: [],
  schedule: [],
  share: false,
  read: 0,
  display: "",
};
const userKey = (u) => u.id || (u.authority ? "demo-staff" : "demo-customer");
const dateKey = (t) => new Date(t + 19800000).toISOString().slice(0, 10);
export function mobility(app, { demo, sampleTraffic = demo, sessions, city }) {
  const db = new DatabaseSync(
    demo || process.env.NODE_ENV === "test"
      ? ":memory:"
      : process.env.FLOWCITY_DB || "flowcity.sqlite",
  );
  db.exec(`CREATE TABLE IF NOT EXISTS profiles(owner TEXT PRIMARY KEY, value TEXT);
 CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,owner TEXT,kind TEXT,category TEXT,area TEXT,detail TEXT,status TEXT,created INTEGER,updated INTEGER,expires INTEGER);
 CREATE TABLE IF NOT EXISTS rides(id TEXT PRIMARY KEY,owner TEXT,started INTEGER,seen INTEGER,finished INTEGER,source TEXT,dest TEXT,km REAL,cost REAL,carbon REAL,outcome TEXT);
 CREATE TABLE IF NOT EXISTS logs(ride TEXT PRIMARY KEY,units REAL,unit TEXT,toll REAL,overs INTEGER,peak INTEGER);
 CREATE TABLE IF NOT EXISTS incident_log(seq INTEGER PRIMARY KEY,incident TEXT NOT NULL,stamp INTEGER NOT NULL,actor TEXT NOT NULL,priority TEXT NOT NULL,team TEXT NOT NULL,note TEXT NOT NULL,state TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS incident_history ON incident_log(incident,seq);
 CREATE TABLE IF NOT EXISTS samples(stamp INTEGER,zone TEXT,score INTEGER,minutes INTEGER,forecast INTEGER,PRIMARY KEY(stamp,zone));
 CREATE INDEX IF NOT EXISTS rides_owner ON rides(owner,started);
 CREATE INDEX IF NOT EXISTS events_state ON events(kind,status,updated);`);
  const all = (q, ...args) => db.prepare(q).all(...args),
    run = (q, ...args) => db.prepare(q).run(...args);
  const prefs = (id) => ({
    ...baseline,
    ...JSON.parse(
      db.prepare("SELECT value FROM profiles WHERE owner=?").get(id)?.value ||
        "{}",
    ),
  });
  const activity = new Map(),
    emergencies = new Map();
  const purge = () => {
    for (const [id, v] of emergencies)
      if (v.expires <= Date.now()) emergencies.delete(id);
    for (const [id, t] of activity)
      if (t < Date.now() - 5 * minute) activity.delete(id);
  };
  setInterval(purge, minute).unref();
  const push = (owner, kind, category, area, detail, status, expires = 0) =>
    run(
      "INSERT INTO events VALUES (?,?,?,?,?,?,?,?,?,?)",
      randomUUID(),
      owner,
      kind,
      category,
      area,
      detail,
      status,
      Date.now(),
      Date.now(),
      expires,
    );
  if (demo) {
    const t = Date.now();
    run(
      "INSERT INTO profiles VALUES (?,?)",
      "demo-customer",
      JSON.stringify({
        ...baseline,
        places: [
          { name: "Home", address: "Vijay Nagar Square" },
          { name: "Office", address: "Rajwada" },
          { name: "College", address: "Palasia Square" },
        ],
      }),
    );
    for (let i = 1; i <= 5; i++)
      run(
        "INSERT INTO rides VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        randomUUID(),
        "demo-customer",
        t - i * day - 1200000,
        t - i * day,
        t - i * day,
        "Rajwada",
        ["Vijay Nagar Square", "Bhawarkuan Square", "Palasia Square"][i % 3],
        4 + i,
        ((4 + i) * 100) / 14,
        ((4 + i) * 2.31) / 14,
        "Arrived",
      );
    push(
      "demo-customer",
      "incident",
      "Accident",
      "LIG Square",
      "Slow traffic at the junction",
      "Pending",
    );
    push(
      "demo-staff",
      "closure",
      "Road closure",
      "Kanadia Road",
      "Use Ring Road during repairs.",
      "Published",
      t + day,
    );
  }
  function sample(snapshot) {
    if (sampleTraffic && !demo) return;
    for (const r of snapshot.rows) {
      const add = (t, score) =>
        run(
          "INSERT OR IGNORE INTO samples VALUES(?,?,?,?,?)",
          Math.floor(t / 300000) * 300000,
          r.zone,
          score,
          r.min,
          r.next,
        );
      if (demo)
        for (let i = 1; i <= 60; i++)
          add(
            snapshot.time - i * 12 * 3600000,
            Math.max(0, Math.round(r.score + 14 * Math.sin(i * 1.7))),
          );
      const previous = db
        .prepare(
          "SELECT round(avg(score)) AS mean,count(*) AS n FROM samples WHERE zone=? AND stamp>=? AND stamp<? AND abs(((stamp+19800000)/3600000)%24 - ((?+19800000)/3600000)%24)<=1",
        )
        .get(
          r.zone,
          snapshot.time - 28 * day,
          snapshot.time - 3600000,
          snapshot.time,
        );
      if (previous.n >= 5) {
        r.usual = previous.mean;
        r.unusual = r.score >= previous.mean + 20;
      }
      add(snapshot.time, r.score);
    }
    run("DELETE FROM samples WHERE stamp<?", Date.now() - 32 * day);
  }
  function share(user, lat, lng) {
    const id = userKey(user);
    if (prefs(id).share && validPoint([lat, lng]))
      emergencies.set(id, {
        id: randomUUID(),
        lat,
        lng,
        created: Date.now(),
        expires: Date.now() + 30 * minute,
        status: "Active",
      });
  }
  app.get("/api/desk", (req, res) => {
    const id = userKey(req.user),
      now = Date.now();
    activity.set(id, now);
    purge();
    const feed = all(
      "SELECT id,kind,category,area,detail,status,created,updated,expires FROM events WHERE (status='Published' AND expires>?) OR (kind='incident' AND (status='Verified' OR owner=?)) ORDER BY updated DESC LIMIT 150",
      now,
      id,
    );
    res.json({
      prefs: prefs(id),
      feed,
      shared: emergencies.has(id),
      history: all(
        "SELECT rides.*,units,unit,toll,overs,peak FROM rides LEFT JOIN logs ON ride=rides.id WHERE owner=? AND finished IS NOT NULL ORDER BY started DESC LIMIT 100",
        id,
      ),
    });
  });
  app.post("/api/preferences", (req, res) => {
    const id = userKey(req.user),
      p = prefs(id),
      v = req.body || {};
    if (["Bike", "Car"].includes(v.mode)) p.mode = v.mode;
    if ([0, 1, 2].includes(v.preference)) p.preference = v.preference;
    if ([0, 15, 30, 60, 120].includes(v.timer)) p.timer = v.timer;
    if ([0, 5, 10, 15, 30].includes(v.stopMinutes))
      p.stopMinutes = v.stopMinutes;
    if (typeof v.medical === "string") p.medical = text(v.medical, 180);
    if (v.vehicle !== undefined) {
      if (
        !["Petrol", "Diesel", "Electric"].includes(v.vehicle) ||
        ![v.mileage, v.price, v.co2].every(
          (n) => Number.isFinite(n) && n >= 0 && n <= 10000,
        ) ||
        v.mileage < 0.1
      )
        return invalid(res);
      Object.assign(p, {
        vehicle: v.vehicle,
        mileage: v.mileage,
        price: v.price,
        co2: v.co2,
      });
    }
    if (typeof v.display === "string") p.display = text(v.display, 50);
    if (typeof v.share === "boolean") {
      p.share = v.share;
      if (!v.share) emergencies.delete(id);
    }
    if (v.read === true) p.read = Date.now();
    for (const field of ["places", "schedule"])
      if (v[field] !== undefined) {
        const items = v[field];
        if (
          !Array.isArray(items) ||
          items.length > 30 ||
          items.some(
            (x) =>
              !text(x?.address) ||
              !text(x.name, 50) ||
              (field === "schedule" && !Number.isSafeInteger(x.at)),
          )
        )
          return invalid(res);
        p[field] = items.map((x) => ({
          name: text(x.name, 50),
          address: text(x.address),
          ...(field === "schedule" ? { at: x.at } : {}),
        }));
      }
    run("INSERT OR REPLACE INTO profiles VALUES (?,?)", id, JSON.stringify(p));
    res.json(p);
  });
  app.post("/api/safe", (req, res) => {
    emergencies.delete(userKey(req.user));
    res.json({ ok: true });
  });
  app.post("/api/ride", (req, res) => {
    const owner = userKey(req.user),
      v = req.body || {},
      now = Date.now();
    if (v.action === "start" && text(v.from) && text(v.to)) {
      const id = randomUUID();
      run(
        "INSERT INTO rides(id,owner,started,seen,source,dest) VALUES(?,?,?,?,?,?)",
        id,
        owner,
        now,
        now,
        text(v.from),
        text(v.to),
      );
      return res.json({ id });
    }
    if (!text(v.id)) return invalid(res);
    if (v.action === "pulse")
      run(
        "UPDATE rides SET seen=? WHERE owner=? AND id=? AND finished IS NULL",
        now,
        owner,
        v.id,
      );
    else if (
      v.action === "finish" &&
      Number.isFinite(v.km) &&
      v.km >= 0 &&
      v.km < 50000
    ) {
      const p = prefs(owner),
        units = v.km / p.mileage;
      const bounded = (value, max) =>
        Number.isFinite(value) && value >= 0 && value <= max
          ? Math.round(value)
          : 0;
      const toll = bounded(v.toll, 100000);
      const saved = run(
        "UPDATE rides SET finished=?,km=?,cost=?,carbon=?,outcome=? WHERE owner=? AND id=? AND finished IS NULL",
        now,
        v.km,
        units * p.price + toll,
        units * p.co2,
        v.arrived ? "Arrived" : "Ended",
        owner,
        v.id,
      );
      if (saved.changes)
        run(
          "INSERT INTO logs VALUES(?,?,?,?,?,?)",
          v.id,
          units,
          p.vehicle === "Electric" ? "kWh" : "L",
          toll,
          bounded(v.overs, 50000),
          bounded(v.peak, 500),
        );
    } else return invalid(res);
    res.json({ ok: true });
  });
  app.post(
    "/api/report",
    rateLimit({ windowMs: minute, limit: 6 }),
    (req, res) => {
      const { category, area, detail } = req.body || {};
      if (
        ![
          "Accident",
          "Congestion",
          "Pothole",
          "Road closure",
          "Other",
        ].includes(category) ||
        !text(area) ||
        !text(detail)
      )
        return invalid(res);
      push(
        userKey(req.user),
        "incident",
        category,
        text(area),
        text(detail, 350),
        "Pending",
      );
      res.json({ ok: true });
    },
  );
  app.get("/api/city", async (req, res) => res.json(await city()));
  app.post("/api/local", async (req, res) => {
    const { point, type } = req.body || {};
    if (
      !validPoint(point) ||
      ![
        "weather",
        "hospital",
        "gas_station",
        "parking",
        "electric_vehicle_charging_station",
        "police",
        "incidents",
      ].includes(type)
    )
      return invalid(res);
    if (sampleTraffic && type === "hospital")
      return res.json(localHospitals(point));
    if (sampleTraffic)
      return res.json(
        type === "weather"
          ? { temp: 26, wind: 8, code: 2 }
          : type === "incidents"
            ? demoAlerts
            : [
                {
                  name: "Demo · " + type.replaceAll("_", " "),
                  address: "Rajwada",
                },
              ],
      );
    if (type === "incidents") {
      const items = await services.incidents(point);
      if (!items)
        return res.status(503).json({ error: "Incident feed unavailable." });
      return res.json(
        items.slice(0, 15).map(({ name, detail }) => ({ name, detail })),
      );
    }
    if (type !== "weather")
      return res.json(await services.hospitals(...point, type));
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.search = new URLSearchParams({
      latitude: point[0].toFixed(2),
      longitude: point[1].toFixed(2),
      current: "temperature_2m,weather_code,wind_speed_10m",
    });
    const { current } = await (
      await fetch(url, { signal: AbortSignal.timeout(7000) })
    ).json();
    res.json({
      temp: current.temperature_2m,
      wind: current.wind_speed_10m,
      code: current.weather_code,
    });
  });
  function operations() {
    purge();
    const now = Date.now();
    const online = new Set(
      [...sessions.values()]
        .filter((s) => s.until > now && activity.has(userKey(s.user)))
        .map((s) => userKey(s.user)),
    ).size;
    const active = all(
      "SELECT COUNT(DISTINCT owner) AS n FROM rides WHERE finished IS NULL AND seen>?",
      now - 2 * minute,
    )[0].n;
    const events = all(
      `SELECT e.id,e.kind,e.category,e.area,e.detail,e.status,e.created,e.updated,e.expires,
coalesce(l.seq,0) revision,coalesce(l.priority,'Normal') priority,coalesce(l.team,'') team
FROM events e LEFT JOIN incident_log l ON l.seq=(SELECT max(seq) FROM incident_log WHERE incident=e.id)
WHERE e.status IN ('Pending','Verified') OR e.id IN (SELECT id FROM events ORDER BY updated DESC LIMIT 500)
ORDER BY e.updated DESC`,
    );
    const hotspots = all(
      "SELECT area, count(*) as count FROM events WHERE category='Accident' AND kind='incident' AND status IN ('Verified','Resolved') AND created>? GROUP BY lower(trim(area)) ORDER BY count DESC LIMIT 10",
      now - 30 * day,
    );
    return {
      online,
      active,
      events,
      hotspots,
      emergencies: [...emergencies.values()],
    };
  }
  const inbox = teams(app, db, demo, userKey);
  app.get("/api/admin/operations", (req, res) =>
    res.json({ ...operations(), ...inbox.snapshot(req.user) }),
  );
  app.post("/api/admin/publish", (req, res) => {
    const { kind, area, detail, hours } = req.body || {};
    if (
      !["closure", "alert", "announcement"].includes(kind) ||
      !text(area) ||
      !text(detail) ||
      ![1, 3, 6, 12, 24, 72, 168].includes(hours)
    )
      return invalid(res);
    push(
      userKey(req.user),
      kind,
      {
        closure: "Road closure",
        alert: "Traffic alert",
        announcement: "Announcement",
      }[kind],
      text(area),
      text(detail, 350),
      "Published",
      Date.now() + hours * 3600000,
    );
    res.json({ ok: true });
  });
  function logCase(id, user, state, priority, team, note) {
    return run(
      "INSERT INTO incident_log(incident,stamp,actor,priority,team,note,state) VALUES (?,?,?,?,?,?,?)",
      id,
      Date.now(),
      user.name,
      priority,
      team,
      note,
      state,
    );
  }
  const latestCase = (id) =>
    db
      .prepare(
        "SELECT seq,team,priority FROM incident_log WHERE incident=? ORDER BY seq DESC LIMIT 1",
      )
      .get(id);
  app.get("/api/admin/incidents/:id/history", (req, res) => {
    res.json(
      all(
        "SELECT seq,stamp,actor,priority,team,note,state FROM incident_log WHERE incident=? ORDER BY seq DESC",
        req.params.id,
      ),
    );
  });
  app.post(
    "/api/admin/incidents",
    rateLimit({ windowMs: 60000, limit: 30 }),
    async (req, res) => {
      const { id, priority, team, note, revision } = req.body || {};
      if (
        !text(id) ||
        !["Urgent", "High", "Normal"].includes(priority) ||
        typeof team !== "string" ||
        team.length > 60 ||
        typeof note !== "string" ||
        note.length > 500
      )
        return invalid(res);
      const item = db
        .prepare(
          "SELECT status,category FROM events WHERE id=? AND kind='incident'",
        )
        .get(id);
      if (!item || !["Pending", "Verified"].includes(item.status))
        return invalid(res);
      const prev = latestCase(id);
      if ((prev?.seq ?? 0) !== revision)
        return res.status(409).json({
          error:
            "Case updated by another officer. Refresh the case before saving.",
        });
      if (
        !note.trim() &&
        priority === (prev?.priority ?? "Normal") &&
        team.trim() === (prev?.team ?? "")
      )
        return res.status(400).json({
          error: "Change the assignment or priority, or add an internal note.",
        });
      let alert;
      db.exec("BEGIN IMMEDIATE");
      try {
        const { lastInsertRowid } = logCase(
          id,
          req.user,
          item.status,
          priority,
          cleanTeam(team),
          note.trim(),
        );
        alert = inbox.record(
          Number(lastInsertRowid),
          id,
          prev?.team || "",
          team,
        );
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      const notification = await inbox.notify(alert, {
        id,
        category: item.category,
        priority,
      });
      res.json({ ok: true, notification });
    },
  );
  app.post("/api/admin/decision", (req, res) => {
    const { id, status } = req.body || {};
    if (!text(id)) return invalid(res);
    const emergency = [...emergencies.values()].find((e) => e.id === id);
    if (emergency && status === "Acknowledged") {
      emergency.status = status;
      return res.json({ ok: true });
    }
    const item = db.prepare("SELECT * FROM events WHERE id=?").get(id);
    const allowed = {
      Pending: ["Verified", "Rejected"],
      Verified: ["Resolved"],
      Published: ["Withdrawn"],
    };
    if (!item || !allowed[item.status]?.includes(status)) return invalid(res);
    db.exec("BEGIN IMMEDIATE");
    try {
      run(
        "UPDATE events SET status=?,updated=? WHERE id=?",
        status,
        Date.now(),
        id,
      );
      if (item.kind === "incident") {
        const prev = latestCase(id);
        logCase(
          id,
          req.user,
          status,
          prev?.priority ?? "Normal",
          prev?.team ?? "",
          "",
        );
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    res.json({ ok: true });
  });
  app.get("/api/admin/history", async (req, res) => {
    const period = ["day", "week", "month"].includes(req.query.period)
      ? req.query.period
      : "week";
    const now = Date.now(),
      start = now - { day: 1, week: 7, month: 30 }[period] * day;
    const bucket = period === "day" ? 3600000 : day;
    const series = all(
      "SELECT CAST((stamp+19800000)/? AS INTEGER)*?-19800000 AS t,round(avg(score)) AS score,round(avg(minutes),1) AS minutes,count(*) AS n FROM samples WHERE stamp>=? GROUP BY t ORDER BY t",
      bucket,
      bucket,
      start,
    );
    const zones = all(
      "SELECT zone,round(avg(score)) AS score,round(avg(minutes),1) AS minutes,count(*) AS n FROM samples WHERE stamp>=? GROUP BY zone ORDER BY score DESC",
      start,
    );
    if (!["xlsx", "pdf"].includes(req.query.format))
      return res.json({ series, zones });
    const rows = [
      ["Period (IST)", "Congestion (%)", "Minutes", "Samples"],
      ...series.map((v) => [
        new Date(v.t + 19800000)
          .toISOString()
          .slice(0, period === "day" ? 13 : 10)
          .replace("T", " ") + (period === "day" ? ":00" : ""),
        v.score,
        v.minutes,
        v.n,
      ]),
      ["Corridor", "Congestion (%)", "Minutes", "Samples"],
      ...zones.map((v) => [v.zone, v.score, v.minutes, v.n]),
    ];
    const file = "FlowCity-" + cityName + "-" + period + "-" + dateKey(now);
    if (req.query.format === "xlsx") {
      const { default: Excel } = await import("exceljs");
      const book = new Excel.Workbook(),
        sheet = book.addWorksheet(
          cityName + (sampleTraffic ? " DEMO DATA" : " Traffic"),
        );
      sheet.addRows(rows);
      sheet.columns.forEach((c, i) => (c.width = i ? 22 : 48));
      for (const i of [1, series.length + 2])
        sheet.getRow(i).font = { bold: true, color: { argb: "FF215DE6" } };
      res.attachment(file + ".xlsx");
      res.send(Buffer.from(await book.xlsx.writeBuffer()));
    } else {
      const { default: PDF } = await import("pdfkit");
      const doc = new PDF({ size: "A4", margin: 40 });
      res.attachment(file + ".pdf");
      doc.pipe(res);
      doc
        .fillColor("#215de6")
        .fontSize(21)
        .text("FlowCity   /   " + cityName + " traffic");
      doc
        .fontSize(11)
        .text(
          (sampleTraffic ? "DEMO DATA  /  " : "") +
            period +
            " report    " +
            dateKey(now),
        )
        .moveDown();
      let y = doc.y;
      for (const row of rows) {
        if (y > 774) {
          doc.addPage();
          y = 40;
        }
        const head = typeof row[1] === "string";
        doc
          .font(head ? "Helvetica-Bold" : "Helvetica")
          .fontSize(10)
          .fillColor(head ? "#215de6" : "#172845");
        row.forEach((x, i) =>
          doc.text(String(x).replace("→", " to "), [40, 273, 397, 478][i], y, {
            lineBreak: false,
          }),
        );
        y += 19;
      }
      doc.end();
    }
  });
  return { share, sample, profile: (user) => prefs(userKey(user)) };
}
