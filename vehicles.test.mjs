import { center } from "./location.mjs";
// Local integration test. Uses real FastAPI and weights, isolated in-memory app data.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { openAsBlob } from "node:fs";
import { io } from "socket.io-client";
const proc = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    PORT: "31517",
    HOST: "127.0.0.1",
    DEMO_MODE: "true",
    NODE_ENV: "test",
    MAX_UPLOAD_MB: "40",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const origin = "http://127.0.0.1:31517",
  base = origin + "/api/admin/vehicle-detection/";
let cookie = "",
  socket;
async function login(role) {
  const res = await fetch(origin + "/api/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ role }),
  });
  cookie = res.headers.get("set-cookie").split(";")[0];
}
async function call(path, data, status = 200, method) {
  const form = data instanceof FormData;
  const r = await fetch(base + path, {
    method: method || (data ? "POST" : "GET"),
    headers: {
      cookie,
      ...(form
        ? { "x-flow-upload": "1" }
        : { "content-type": "application/json" }),
    },
    body: form ? data : data ? JSON.stringify(data) : undefined,
  });
  if (r.status !== status)
    throw Error(
      path + " returned " + r.status + " " + (await r.text()).slice(0, 120),
    );
  if (status >= 400) return;
  return r.json();
}
const upload = (file, name, road) => {
  const form = new FormData();
  form.append("file", file, name);
  for (const [k, v] of Object.entries(road || {})) form.append(k, v);
  return form;
};
try {
  await once(proc.stdout, "data");
  await call("status", null, 401);
  await login("commuter");
  await call("status", null, 403);
  await call("video", upload(new Blob(["fake"]), "fake.mp4"), 403);
  socket = io(origin, { extraHeaders: { cookie }, reconnection: false });
  await once(socket, "connect_error");
  socket.close();
  await login("authority");
  socket = io(origin, { extraHeaders: { cookie } });
  await once(socket, "connect");
  const updates = [],
    records = [];
  socket.on("vehicle:job-progress", (v) => updates.push(v));
  socket.on("vehicle:counts-updated", (v) => records.push(v));
  const status = await call("status");
  assert.ok(status.loaded, status.error);
  const [a, b] = status.roads;
  const c = await call("cameras", {
    ...a,
    name: "Test",
    sourceType: "live_cctv",
  });
  await call(
    "cameras/" + c.id,
    {
      ...a,
      name: "Camera",
      sourceType: "live_cctv",
      location: { lat: center[0], lng: center[1] },
    },
    200,
    "PUT",
  );
  await call("stream/start", { cameraId: c.id }, 409);
  await call("cameras/" + c.id, {}, 200, "DELETE");
  await call("video", upload(new Blob(["text"]), "a.txt", a), 415);
  await call("video", upload(new Blob(["broken"]), "a.mp4", a), 415);
  await call(
    "video",
    upload(new Blob([new Uint8Array(41 * 1024 ** 2)]), "large.mp4", a),
    413,
  );
  const frame = await call(
    "frame",
    upload(await openAsBlob("vehicle-data/traffic.jpg"), "traffic.jpg"),
  );
  assert.ok(frame.boxes.length && frame.boxes[0].confidence > 0);
  console.log(
    "Auth, sockets, CRUD, file limits, corrupt header and frame",
    frame.counts,
  );
  const run = async (road, file, name) => {
    const job = await call("video", upload(file, name, road), 202);
    for (let i = 0; i < 100; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const s = await call("jobs/" + job.id);
      if (["failed", "completed"].includes(s.status)) return s;
    }
    throw Error("Processing timed out");
  };
  assert.equal(
    (await run(a, new Blob(["0000ftypbroken"]), "broken.mp4")).status,
    "failed",
  );
  const clip = await openAsBlob("vehicle-data/traffic.mp4");
  for (const road of [a, b]) {
    const job = await run(road, clip, "traffic.mp4");
    assert.equal(job.status, "completed", job.error);
    const r = job.result;
    assert.equal(r.maxVisible, Math.max(...r.samples.map((s) => s.total)));
    assert.ok(r.unique > 0);
    assert.equal(
      r.unique,
      Object.values(r.counts).reduce((a, b) => a + b, 0),
    );
    const jpg = await fetch(
      base + "annotated/" + job.id + "?frame=" + r.peakFrame,
      { headers: { cookie } },
    );
    assert.equal(jpg.headers.get("content-type"), "image/jpeg");
    assert.ok((await jpg.arrayBuffer()).byteLength > 3000);
    console.log(
      job.id,
      road.route,
      r.counts,
      r.unique,
      r.maxVisible,
      r.samples.length,
      r.peakFrame,
    );
  }
  const summary = await call("summary");
  assert.equal(summary.records, 2);
  assert.equal(
    summary.total,
    records.reduce((sum, r) => sum + r.totalCount, 0),
  );
  assert.equal(Object.keys(summary.routes).length, 2);
  assert.equal(Object.keys(summary.junctions).length, 2);
  assert.equal((await call("latest?by=junctionId")).length, 2);
  assert.equal((await call("history?bucket=day"))[0].n, 2);
  assert.equal((await call("history?roadSegmentId=R1")).length, 1);
  assert.equal((await call("summary?sourceType=live_cctv")).total, 0);
  assert.ok(updates.some((s) => s.progress > 0 && s.progress < 100));
  console.log(
    "Socket events",
    updates.length,
    records.length,
    "summary",
    summary,
  );
} finally {
  socket?.close();
  proc.kill();
}
