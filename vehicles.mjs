import { DatabaseSync } from "node:sqlite";
import { openAsBlob } from "node:fs";
import { unlink } from "node:fs/promises";
import { join, extname, basename } from "node:path";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { Server } from "socket.io";
import express from "express";
import multer from "multer";
import { roads, seedCity } from "./seed-city.mjs";
import { lookup } from "./locations.mjs";
import { inside } from "./location.mjs";

const env = process.env,
  endpoint =
    (env.FASTAPI_URL || "http://127.0.0.1:8150").replace(/\/$/, "") +
    "/vehicle-detection/";
const secret = env.VEHICLE_API_TOKEN || "";
const sources = ["uploaded_video", "live_cctv"];
const maxMB = Number(env.MAX_UPLOAD_MB || 200);
const levels = ["Low", "Moderate", "Heavy", "Severe"];
const limits = [
  Number(env.DENSITY_MODERATE || 5),
  Number(env.DENSITY_HEAVY || 12),
  Number(env.DENSITY_SEVERE || 25),
];
if (
  !Number.isInteger(maxMB) ||
  maxMB < 1 ||
  limits.some((n, i) => !Number.isInteger(n) || n <= (limits[i - 1] || 0))
)
  throw Error("Check upload and density settings");
const density = (n) => levels[limits.filter((v) => n >= v).length];
const streams = (env.CCTV_STREAM_URLS || "").split("|").filter(Boolean);
const streamRef = (url) => createHash("sha256").update(url).digest("hex");
const resolveStream = (ref) => streams.find((url) => streamRef(url) === ref);
const validId = (id) => /^[a-f0-9]{32}$/.test(id);
const reject = (res, error, code = 400) => res.status(code).json({ error });
async function ai(path, body, raw = false) {
  if (!secret)
    throw Object.assign(Error("Configure VEHICLE_API_TOKEN on the server."), {
      status: 503,
    });
  const headers = { "x-vehicle-key": secret };
  if (body && !(body instanceof FormData)) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(body);
  }
  const r = await fetch(endpoint + path, {
    headers,
    body,
    method: body ? "POST" : "GET",
    signal: AbortSignal.timeout(body ? 120000 : 15000),
    redirect: "error",
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw Object.assign(
      Error(typeof d.detail === "string" ? d.detail : "AI request rejected."),
      { status: r.status },
    );
  }
  return raw ? r : r.json();
}
export function vehicleRoutes({ app, server, sessions, demo, approved }) {
  const db = new DatabaseSync(
    demo || env.NODE_ENV === "test"
      ? ":memory:"
      : env.FLOWCITY_DB || "flowcity.sqlite",
  );
  db.exec(`
CREATE TABLE IF NOT EXISTS vehicle_jobs(id TEXT PRIMARY KEY,cameraId TEXT,videoName TEXT,status TEXT,progress INTEGER,error TEXT,created INTEGER,detail TEXT);
CREATE TABLE IF NOT EXISTS vehicle_counts(id TEXT PRIMARY KEY,cameraId TEXT,junctionId TEXT,roadSegmentId TEXT,timestamp INTEGER,counts TEXT,totalCount INTEGER,maxVisible INTEGER,densityLevel TEXT,sourceType TEXT,videoName TEXT);
CREATE INDEX IF NOT EXISTS vehicles_time ON vehicle_counts(sourceType,timestamp);`);
  const run = (sql, ...v) => db.prepare(sql).run(...v),
    all = (sql, ...v) => db.prepare(sql).all(...v),
    one = (sql, ...v) => db.prepare(sql).get(...v);
  seedCity(db);
  const camera = (id) => one("SELECT * FROM cameras WHERE id=?", id);
  const getJob = (id) =>
    one(
      "SELECT id,cameraId,videoName,status,progress,error,created FROM vehicle_jobs WHERE id=?",
      id,
    );
  const router = express.Router(),
    base = "/api/admin/vehicle-detection";
  const io = new Server(server, {
    serveClient: false,
    allowRequest: (req, done) => {
      try {
        done(
          null,
          !req.headers.origin ||
            new URL(req.headers.origin).host === req.headers.host,
        );
      } catch {
        done(null, false);
      }
    },
  });
  io.use(async (socket, next) => {
    const sid = socket.request.headers.cookie?.match(
      /(?:^|; *)flow=([a-f0-9-]+)/,
    )?.[1];
    const s = sessions.get(sid);
    try {
      if (s?.until > Date.now() && (await approved(s.user))) {
        socket.data.sid = sid;
        return next();
      }
    } catch {}
    next(Error("Authority required"));
  });
  function emit(event, payload) {
    for (const s of io.sockets.sockets.values()) {
      const current = sessions.get(s.data.sid);
      if (!current?.user.authority || current.until < Date.now())
        s.disconnect(true);
      else s.emit(event, payload);
    }
  }
  setInterval(async () => {
    for (const s of io.sockets.sockets.values()) {
      const current = sessions.get(s.data.sid);
      try {
        if (
          !current ||
          current.until < Date.now() ||
          !(await approved(current.user))
        )
          s.disconnect(true);
      } catch {
        s.disconnect(true);
      }
    }
  }, 30000).unref();
  function saveResult(c, id, videoName, counts, totalCount, maxVisible) {
    const timestamp = Date.now(),
      densityLevel = density(maxVisible);
    const record = {
      id,
      cameraId: c.id,
      junctionId: c.junctionId,
      roadSegmentId: c.roadSegmentId,
      timestamp,
      counts,
      totalCount,
      maxVisible,
      densityLevel,
      sourceType: c.sourceType,
      videoName,
    };
    run(
      "INSERT INTO vehicle_counts VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      id,
      c.id,
      c.junctionId,
      c.roadSegmentId,
      timestamp,
      JSON.stringify(counts),
      totalCount,
      maxVisible,
      densityLevel,
      c.sourceType,
      videoName,
    );
    run(
      "UPDATE cameras SET lastProcessedAt=?,status=? WHERE id=?",
      timestamp,
      c.sourceType === "uploaded_video" ? "completed" : "running",
      c.id,
    );
    return record;
  }
  function callback(req, res) {
    const value = Buffer.from(req.get("x-vehicle-key") || ""),
      expected = Buffer.from(secret);
    if (
      !secret ||
      value.length !== expected.length ||
      !timingSafeEqual(value, expected)
    )
      return res.sendStatus(403);
    const { cameraId, status, counts } = req.body || {};
    const c = typeof cameraId === "string" && camera(cameraId);
    if (
      !c ||
      c.sourceType !== "live_cctv" ||
      !["running", "starting"].includes(c.status)
    )
      return res.sendStatus(409);
    if (status === "failed") {
      run("UPDATE cameras SET status='failed' WHERE id=?", c.id);
      emit("vehicle:counts-updated", { cameraId });
      return res.json({ ok: true });
    }
    if (
      status !== "running" ||
      !counts ||
      !Object.values(counts).length ||
      Object.values(counts).some((v) => !Number.isSafeInteger(v) || v < 0)
    )
      return res.sendStatus(400);
    const n = Object.values(counts).reduce((a, b) => a + b, 0);
    emit(
      "vehicle:counts-updated",
      saveResult(c, randomUUID(), null, counts, n, n),
    );
    res.json({ ok: true });
  }
  function progress(id) {
    emit("vehicle:job-progress", getJob(id));
  }
  async function watch(id) {
    const job = getJob(id);
    let misses = 0;
    for (;;) {
      await new Promise((r) => setTimeout(r, 850));
      let state;
      try {
        state = await ai("jobs/" + id);
        misses = 0;
      } catch (e) {
        if (e.status !== 404 && ++misses < 30) continue;
        state = {
          status: "failed",
          error: "Processing service interrupted. Retry the upload.",
        };
      }
      if (state.status === "completed") {
        const v = state.result;
        db.exec("BEGIN IMMEDIATE");
        try {
          const record = saveResult(
            camera(job.cameraId),
            id,
            job.videoName,
            v.counts,
            v.unique,
            v.maxVisible,
          );
          run(
            "UPDATE vehicle_jobs SET status='completed',progress=100,detail=? WHERE id=?",
            JSON.stringify(v),
            id,
          );
          db.exec("COMMIT");
          progress(id);
          emit("vehicle:counts-updated", record);
          return;
        } catch {
          db.exec("ROLLBACK");
          state = { status: "failed", error: "Could not store video results." };
        }
      }
      run(
        "UPDATE vehicle_jobs SET status=?,progress=?,error=? WHERE id=?",
        state.status,
        state.progress ?? null,
        state.error || null,
        id,
      );
      run("UPDATE cameras SET status=? WHERE id=?", state.status, job.cameraId);
      progress(id);
      if (state.status === "failed") return;
    }
  }
  const monitor = (id) =>
    watch(id).catch(() => console.error("Vehicle job monitor failed", id));
  for (const { id } of all(
    "SELECT id FROM vehicle_jobs WHERE status IN ('queued','processing')",
  ))
    monitor(id);
  const busy = (id) =>
    !!one(
      "SELECT id FROM vehicle_jobs WHERE cameraId=? AND status IN ('queued','processing')",
      id,
    );
  const publicCam = ({ sourceUrl, ...c }) => ({
    ...c,
    configured: !!resolveStream(sourceUrl),
    location: c.lat == null ? null : { lat: c.lat, lng: c.lng },
  });
  router.get("/status", async (req, res) => {
    let svc;
    try {
      svc = await ai("status");
    } catch (e) {
      svc = {
        loaded: false,
        error: e.status
          ? e.message
          : "YOLO service unavailable. Start FastAPI.",
      };
    }
    if (svc.streams)
      for (const c of all(
        "SELECT id FROM cameras WHERE sourceType='live_cctv' AND status IN ('starting','running')",
      )) {
        const st = svc.streams.find((s) => s.cameraId === c.id)?.status;
        if (!st || st === "failed" || st === "stopped")
          run("UPDATE cameras SET status='failed' WHERE id=?", c.id);
      }
    res.json({
      ...svc,
      roads,
      limits,
      maxMB,
      streamConfigured: streams.length > 0,
    });
  });
  router.get("/cameras", (req, res) =>
    res.json(all("SELECT * FROM cameras ORDER BY name").map(publicCam)),
  );
  function change(req, res) {
    const old = req.params.id ? camera(req.params.id) : null;
    if (req.params.id && !old) return res.sendStatus(404);
    if (
      old &&
      (reserved.has(old.id) ||
        busy(old.id) ||
        ["running", "starting"].includes(old.status))
    )
      return reject(res, "Stop the source before editing.", 409);
    const { name, sourceType, junctionId, roadSegmentId, location, sourceUrl } =
      req.body || {};
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 80 ||
      !sources.includes(sourceType) ||
      (old && old.sourceType !== sourceType) ||
      !roads.some(
        (r) => r.junctionId === junctionId && r.roadSegmentId === roadSegmentId,
      )
    )
      return reject(res, "Select a valid name, junction and route.");
    if (
      location != null &&
      (!Number.isFinite(location.lat) ||
        !Number.isFinite(location.lng) ||
        !inside([location.lat, location.lng]) ||
        Math.abs(location.lng) > 180)
    )
      return reject(res, "Invalid location.");
    const address =
      sourceType === "live_cctv"
        ? sourceUrl || resolveStream(old?.sourceUrl) || null
        : null;
    if (
      address &&
      (!streams.includes(address) || !/^https?:\/\/|^rtsp:\/\//i.test(address))
    )
      return reject(
        res,
        "URL must match a server-approved CCTV_STREAM_URLS entry.",
      );
    const id = old?.id || randomUUID();
    run(
      "INSERT OR REPLACE INTO cameras VALUES(?,?,?,?,?,?,?,?,?,?)",
      id,
      name.trim(),
      sourceType,
      address ? streamRef(address) : null,
      junctionId,
      roadSegmentId,
      location?.lat ?? lookup(junctionId)[0],
      location?.lng ?? lookup(junctionId)[1],
      "idle",
      old?.lastProcessedAt ?? null,
    );
    res.json(publicCam(camera(id)));
  }
  router.post("/cameras", change);
  router.put("/cameras/:id", change);
  router.delete("/cameras/:id", (req, res) => {
    const c = camera(req.params.id);
    if (!c) return res.sendStatus(404);
    if (
      reserved.has(c.id) ||
      busy(c.id) ||
      ["running", "starting"].includes(c.status)
    )
      return reject(res, "Stop processing before removing this source.", 409);
    run("DELETE FROM cameras WHERE id=?", c.id);
    res.json({ ok: true });
  });
  router.post("/stream/:action", async (req, res) => {
    const action = req.params.action,
      c = typeof req.body?.cameraId === "string" && camera(req.body.cameraId);
    if (
      !["start", "stop"].includes(action) ||
      !c ||
      c.sourceType !== "live_cctv"
    )
      return reject(res, "Select a live camera.");
    if (action === "start" && !resolveStream(c.sourceUrl))
      return reject(
        res,
        "No live CCTV connected. Requires external CCTV/RTSP setup.",
        409,
      );
    if (action === "start" && ["running", "starting"].includes(c.status))
      return reject(res, "Camera already active.", 409);
    if (action === "start")
      run("UPDATE cameras SET status='starting' WHERE id=?", c.id);
    try {
      const result = await ai("stream/" + action, {
        cameraId: c.id,
        sourceUrl: resolveStream(c.sourceUrl) || "",
      });
      if (action === "stop")
        run("UPDATE cameras SET status='stopped' WHERE id=?", c.id);
      res.json(result);
    } catch (e) {
      if (action === "start")
        run("UPDATE cameras SET status='failed' WHERE id=?", c.id);
      throw e;
    }
  });
  const dir = join(env.VEHICLE_DATA_DIR || "vehicle-data", "incoming");
  const upload = multer({
    dest: dir,
    limits: {
      fileSize: maxMB * 1024 ** 2,
      files: 1,
      fields: 5,
      fieldSize: 500,
    },
  }).single("file");
  const reserved = new Set();
  for (const kind of ["video", "frame"])
    router.post("/" + kind, upload, async (req, res) => {
      const f = req.file;
      if (!f) return reject(res, "Choose a file.");
      let held;
      try {
        const video = kind === "video";
        if (
          !(
            video ? [".mp4", ".mov", ".mkv", ".avi"] : [".jpg", ".jpeg", ".png"]
          ).includes(extname(f.originalname).toLowerCase())
        )
          return reject(res, "Unsupported file type.", 415);
        let c;
        if (video) {
          const road = roads.find(
            (r) =>
              r.junctionId === req.body.junctionId &&
              r.roadSegmentId === req.body.roadSegmentId,
          );
          if (!road) return reject(res, "Invalid junction or route.");
          c = req.body.cameraId
            ? camera(req.body.cameraId)
            : one(
                "SELECT * FROM cameras WHERE sourceType='uploaded_video' AND roadSegmentId=? ORDER BY rowid LIMIT 1",
                road.roadSegmentId,
              );
          if (
            (req.body.cameraId && !c) ||
            (c &&
              (c.sourceType !== "uploaded_video" ||
                c.roadSegmentId !== road.roadSegmentId))
          )
            return reject(res, "Select a matching video source.");
          if (!c) {
            const id = randomUUID();
            run(
              "INSERT INTO cameras VALUES(?,?,?,?,?,?,?,?,?,?)",
              id,
              road.junctionId + " uploads",
              "uploaded_video",
              null,
              road.junctionId,
              road.roadSegmentId,
              ...lookup(road.junctionId),
              "idle",
              null,
            );
            c = camera(id);
          }
          if (busy(c.id) || reserved.has(c.id))
            return reject(
              res,
              "This source is already processing a video.",
              409,
            );
          reserved.add(c.id);
          held = c.id;
        }
        const form = new FormData();
        form.append(
          "file",
          await openAsBlob(f.path, { type: f.mimetype }),
          basename(f.originalname),
        );
        const v = await ai(kind, form);
        if (!video) return res.json(v);
        run(
          "INSERT INTO vehicle_jobs VALUES(?,?,?,?,?,?,?,?)",
          v.id,
          c.id,
          basename(f.originalname).slice(0, 200),
          "queued",
          0,
          null,
          Date.now(),
          null,
        );
        run("UPDATE cameras SET status='queued' WHERE id=?", c.id);
        progress(v.id);
        monitor(v.id);
        res.status(202).json(getJob(v.id));
      } finally {
        if (held) reserved.delete(held);
        await unlink(f.path).catch(() => {});
      }
    });
  router.get("/jobs", (req, res) =>
    res.json(
      all(
        "SELECT id,cameraId,videoName,status,progress,error,created FROM vehicle_jobs ORDER BY created DESC",
      ),
    ),
  );
  router.get("/jobs/:id", (req, res) => {
    const row = one("SELECT * FROM vehicle_jobs WHERE id=?", req.params.id);
    if (!row) return res.sendStatus(404);
    const { detail, ...job } = row;
    res.json({
      ...job,
      ...one(
        "SELECT junctionId,roadSegmentId,densityLevel FROM vehicle_counts WHERE id=?",
        row.id,
      ),
      result: detail ? JSON.parse(detail) : null,
    });
  });
  router.get("/annotated/:id", async (req, res) => {
    const id = req.params.id,
      frame = Number(req.query.frame ?? 0);
    if (
      !validId(id) ||
      !Number.isSafeInteger(frame) ||
      frame < 0 ||
      getJob(id)?.status !== "completed"
    )
      return res.sendStatus(404);
    const r = await ai("annotated/" + id + "?frame=" + frame, null, true);
    res.type("jpg").send(Buffer.from(await r.arrayBuffer()));
  });
  router.get(["/latest", "/history", "/summary"], (req, res) => {
    const q = req.query,
      type = q.sourceType || "uploaded_video",
      from = Number(q.from ?? 0),
      to = Number(q.to ?? Date.now());
    if (
      !sources.includes(type) ||
      ![from, to].every(Number.isSafeInteger) ||
      from > to ||
      !["raw", "hour", "day"].includes(q.bucket || "raw")
    )
      return reject(res, "Invalid time, source or interval.");
    let rows = all(
      "SELECT * FROM vehicle_counts WHERE sourceType=? AND timestamp BETWEEN ? AND ? ORDER BY timestamp DESC,rowid DESC",
      type,
      from,
      to,
    )
      .filter((r) =>
        ["cameraId", "junctionId", "roadSegmentId"].every(
          (k) => !q[k] || q[k] === r[k],
        ),
      )
      .map((r) => ({ ...r, counts: JSON.parse(r.counts) }));
    const latest = (key) =>
      Array.from(
        new Map([...rows].reverse().map((r) => [r[key], r])).values(),
      ).reverse();
    if (req.path === "/latest")
      return res.json(
        latest(
          ["junctionId", "roadSegmentId"].includes(q.by) ? q.by : "cameraId",
        ),
      );
    if (req.path === "/history") {
      if (!q.bucket || q.bucket === "raw") return res.json(rows);
      const ms = q.bucket === "day" ? 86400000 : 3600000,
        buckets = new Map();
      for (const r of rows) {
        const t = Math.floor((r.timestamp + 19800000) / ms) * ms - 19800000;
        const b = buckets.get(t) || {
          timestamp: t,
          total: 0,
          n: 0,
          sourceType: type,
        };
        b.total += r.totalCount;
        b.n++;
        buckets.set(t, b);
      }
      return res.json(
        [...buckets.values()].reverse().map((b) => ({
          ...b,
          total: type === "live_cctv" ? Math.round(b.total / b.n) : b.total,
        })),
      );
    }
    const live = type === "live_cctv";
    if (live)
      rows = latest("cameraId").filter(
        (r) =>
          camera(r.cameraId)?.status === "running" &&
          Date.now() - r.timestamp <
            Math.max(30000, Number(env.CCTV_INTERVAL_SECONDS || 5) * 3000),
      );
    const distribution = {},
      junctions = {},
      routes = {},
      densityByJunction = {};
    let total = 0;
    for (const r of rows) {
      total += r.totalCount;
      for (const [label, n] of Object.entries(r.counts))
        distribution[label] = (distribution[label] || 0) + n;
      junctions[r.junctionId] = (junctions[r.junctionId] || 0) + r.totalCount;
      routes[r.roadSegmentId] = (routes[r.roadSegmentId] || 0) + r.totalCount;
      densityByJunction[r.junctionId] ??= r.densityLevel;
    }
    const active = one(
      "SELECT count(*) n FROM cameras WHERE sourceType=? AND status IN ('running','processing','queued')",
      type,
    ).n;
    res.json({
      sourceType: type,
      total,
      distribution,
      junctions,
      routes,
      densityByJunction,
      active,
      records: rows.length,
    });
  });
  router.use((err, req, res, next) => {
    if (err instanceof multer.MulterError)
      return reject(
        res,
        err.code === "LIMIT_FILE_SIZE"
          ? "File exceeds " + maxMB + " MB."
          : "Invalid multipart upload.",
        err.code === "LIMIT_FILE_SIZE" ? 413 : 400,
      );
    if (err.status) return reject(res, err.message, err.status);
    reject(res, "Vehicle service unavailable. Check FastAPI and storage.", 503);
  });
  return { router, base, callback };
}
