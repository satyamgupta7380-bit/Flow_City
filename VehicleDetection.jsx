import React, { useState, useEffect, useRef } from "react";
import { io } from "socket.io-client";
import {
  UploadCloud,
  Video,
  Camera,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ChartColumn,
  Trash2,
  Pencil,
  Plus,
  FileVideo,
  Play,
  Square,
} from "lucide-react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  AreaChart,
  Area,
  CartesianGrid,
} from "recharts";
import "./vehicle.css";
const base = "/api/admin/vehicle-detection/";
const stamp = (n) =>
  new Date(n).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
const palette = ["#3170eb", "#16a681", "#f0a529", "#a16bea", "#df5668"];
async function request(path, payload, method) {
  const response = await fetch(base + path, {
    method: method || (payload ? "POST" : "GET"),
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const v = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Error(v.error || "Vehicle data unavailable. Refresh and try again.");
  return v;
}
export function Badge({ live = false }) {
  return (
    <span className={"vdBadge" + (live ? " live" : "")}>
      <Video size={14} />
      {live ? "Live CCTV" : "Uploaded / Sample Video"}
    </span>
  );
}
function Source({ live = false }) {
  return (
    <div className="vdSource">
      <Badge live={live} />
      <small>
        {live
          ? "Requires external CCTV/RTSP setup"
          : "Detection from uploaded video, not live traffic"}
      </small>
    </div>
  );
}
const density = (s) => <span className={"density " + s}>{s} density</span>;
const progress = (s, n) => (
  <div className="vdProgress">
    <span>
      {s} {n != null ? n + "%" : ""}
    </span>
    <progress value={n ?? undefined} max="100" />
  </div>
);
function Junction({ roads, id, choose }) {
  return (
    <label>
      Junction / road segment
      <select value={id} onChange={(e) => choose(e.target.value)} required>
        <option value="">Select a corridor</option>
        {roads.map((r) => (
          <option key={r.roadSegmentId} value={r.roadSegmentId}>
            {r.route}
          </option>
        ))}
      </select>
    </label>
  );
}
function Upload({ status, cameras, uploaded, job }) {
  const [file, pick] = useState(null),
    [road, select] = useState(""),
    [cameraId, cam] = useState(""),
    [pct, setPct] = useState(null),
    [error, fail] = useState(""),
    [over, hover] = useState(false);
  const input = useRef(null);
  function choose(f) {
    fail("");
    pick(null);
    if (!f) return;
    if (!/\.(mp4|mov|avi|mkv)$/i.test(f.name))
      return fail("Choose MP4, AVI, MOV or MKV.");
    if (!f.size || f.size > status.maxMB * 1024 ** 2)
      return fail("Choose a non-empty file up to " + status.maxMB + " MB.");
    pick(f);
  }
  function submit(e) {
    e.preventDefault();
    if (!file || !road || pct !== null) return;
    const body = new FormData(),
      r = status.roads.find((v) => v.roadSegmentId === road);
    body.append("junctionId", r.junctionId);
    body.append("roadSegmentId", road);
    if (cameraId) body.append("cameraId", cameraId);
    body.append("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", base + "video");
    xhr.setRequestHeader("x-flow-upload", "1");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) setPct(Math.floor((100 * e.loaded) / e.total));
    };
    xhr.onload = () => {
      setPct(null);
      if (xhr.status !== 202)
        return fail(
          xhr.response?.error || "Upload rejected. Check file size and access.",
        );
      pick(null);
      uploaded(xhr.response);
    };
    xhr.onerror = () => {
      setPct(null);
      fail("Upload interrupted. Check your connection.");
    };
    fail("");
    setPct(0);
    xhr.send(body);
  }
  return (
    <section className="panel">
      <div className="panelTitle">
        <h2>
          <UploadCloud />
          Analyse a recording
        </h2>
        <Badge />
      </div>
      <form className="entryForm" onSubmit={submit}>
        <input
          hidden
          ref={input}
          aria-label="Traffic video"
          type="file"
          accept=".mp4,.avi,.mov,.mkv"
          onChange={(e) => {
            choose(e.target.files[0]);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          disabled={pct !== null}
          className={"dropVideo " + (over ? "over" : "")}
          onClick={() => input.current.click()}
          onDragOver={(e) => {
            e.preventDefault();
            hover(true);
          }}
          onDragLeave={() => hover(false)}
          onDrop={(e) => {
            e.preventDefault();
            hover(false);
            if (pct === null) choose(e.dataTransfer.files[0]);
          }}
        >
          {file ? <FileVideo size={32} /> : <UploadCloud size={32} />}
          <strong>
            {file ? file.name : "Drop a traffic video or browse files"}
          </strong>
          <small>
            {file
              ? (file.size / 1048576).toFixed(1) + " MB · Choose another file"
              : "MP4, AVI, MOV or MKV · Up to " + status.maxMB + " MB"}
          </small>
        </button>
        <Junction
          roads={status.roads}
          id={road}
          choose={(v) => {
            select(v);
            cam("");
          }}
        />
        {road && (
          <label>
            Video source
            <select value={cameraId} onChange={(e) => cam(e.target.value)}>
              <option value="">Automatic for this corridor</option>
              {cameras
                .filter(
                  (c) =>
                    c.roadSegmentId === road &&
                    c.sourceType === "uploaded_video",
                )
                .map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        <button
          className="primary"
          disabled={!file || !road || pct !== null || !status.loaded}
        >
          {pct === null ? "Analyse video" : "Uploading…"}
        </button>
        {pct !== null && progress("Uploading", pct)}
        {job &&
          ["queued", "processing"].includes(job.status) &&
          progress(job.status, job.progress)}
        {error && <p role="alert">{error}</p>}
      </form>
      <small>Detection from uploaded video, not live traffic</small>
    </section>
  );
}
function Result({ job }) {
  const r = job.result,
    [index, set] = useState(r.annotations.indexOf(r.peakFrame)),
    [missing, fail] = useState(false);
  const frame = r.annotations[index],
    sample = r.samples.find((v) => v.frame === frame);
  function choose(i) {
    fail(false);
    set(i);
  }
  return (
    <section className="panel vdResult">
      <div className="panelTitle">
        <div>
          <h2>{job.videoName}</h2>
          <p>
            {job.junctionId} · {stamp(job.created)}
          </p>
        </div>
        <Source />
      </div>
      <div className="vdLayout">
        <div>
          {missing ? (
            <p role="alert">
              Annotated frame unavailable. Check FastAPI storage.
            </p>
          ) : (
            <img
              src={base + "annotated/" + job.id + "?frame=" + frame}
              alt={"Vehicle detections in frame " + frame}
              onError={() => fail(true)}
            />
          )}
          <div className="vdScrub">
            <button
              aria-label="Previous frame"
              disabled={index === 0}
              onClick={() => choose(index - 1)}
            >
              <ChevronLeft />
            </button>
            <input
              aria-label="Annotated frames"
              type="range"
              min="0"
              max={r.annotations.length - 1}
              value={index}
              onChange={(e) => choose(+e.target.value)}
            />
            <button
              aria-label="Next frame"
              disabled={index === r.annotations.length - 1}
              onClick={() => choose(index + 1)}
            >
              <ChevronRight />
            </button>
          </div>
          <small>
            {sample.seconds.toFixed(1)} s · Frame {frame} · {sample.total}{" "}
            visible · {index + 1} of {r.annotations.length} key frames
          </small>
        </div>
        <div className="stack">
          <div className="vdMetrics">
            <div>
              <small>Unique vehicles counted</small>
              <b>{r.unique}</b>
            </div>
            <div>
              <small>Max vehicles visible in one frame</small>
              <b>{r.maxVisible}</b>
            </div>
          </div>
          <div className="inline">
            {density(job.densityLevel)}
            <button
              className="action"
              onClick={() => choose(r.annotations.indexOf(r.peakFrame))}
            >
              Peak frame
            </button>
          </div>
          <div className="vdMetrics">
            {Object.entries(r.counts).map(([k, n]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{n}</b>
              </div>
            ))}
          </div>
          <small>
            ByteTrack · {r.samples.length} samples · every {r.stride} frames.
            IDs estimate unique vehicles within this video. Density uses peak
            visibility.
          </small>
        </div>
      </div>
      <Chart title="Vehicles visible over video time">
        <AreaChart data={r.samples}>
          <XAxis dataKey="seconds" unit="s" minTickGap={36} />
          <YAxis allowDecimals={false} width={30} />
          <Tooltip />
          <Area
            type="linear"
            isAnimationActive={false}
            dataKey="total"
            name="Visible"
            stroke="#3170eb"
            fill="#3170eb"
            fillOpacity={0.16}
          />
        </AreaChart>
      </Chart>
    </section>
  );
}
function Sources({ type, status, cameras, refresh, live }) {
  const [editing, edit] = useState(null),
    [road, set] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  function start(c) {
    edit(c);
    set(c.roadSegmentId || "");
    fail("");
  }
  async function action(path, data, method) {
    wait(true);
    fail("");
    try {
      await request(path, data, method);
      edit(null);
      refresh();
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  function submit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)),
      r = status.roads.find((v) => v.roadSegmentId === road);
    if (!!data.lat !== !!data.lng)
      return fail("Provide both coordinates or leave both empty.");
    action(
      "cameras" + (editing.id ? "/" + editing.id : ""),
      {
        name: data.name,
        sourceUrl: data.sourceUrl,
        sourceType: type,
        roadSegmentId: road,
        junctionId: r.junctionId,
        location: data.lat ? { lat: +data.lat, lng: +data.lng } : null,
      },
      editing.id ? "PUT" : "POST",
    );
  }
  return (
    <section className="panel">
      <div className="panelTitle">
        <h2>
          <Camera />
          {live ? "Live cameras" : "Video sources"}
        </h2>
        <button className="action" onClick={() => start({})}>
          <Plus />
          Add source
        </button>
      </div>
      <Source live={live} />
      {live && !cameras.some((c) => c.status === "running") && (
        <p>No live CCTV connected. Upload a sample video to test detection.</p>
      )}
      {live && !status.streamConfigured && (
        <small>
          Ask the server operator to configure the exact URL in CCTV_STREAM_URLS
          before connecting a camera.
        </small>
      )}
      {editing && (
        <form key={editing.id || "new"} className="entryForm" onSubmit={submit}>
          <label>
            Source name
            <input
              name="name"
              maxLength={80}
              required
              defaultValue={editing.name}
            />
          </label>
          <Junction roads={status.roads} id={road} choose={set} />
          {live && (
            <label>
              Approved RTSP / HTTP URL
              <input
                name="sourceUrl"
                autoComplete="off"
                type="password"
                placeholder={
                  editing.configured
                    ? "Leave blank to keep configured URL"
                    : "rtsp://… or https://…"
                }
              />
            </label>
          )}
          <div className="vdMetrics">
            {["lat", "lng"].map((k) => (
              <label key={k}>
                {k === "lat" ? "Latitude" : "Longitude"} (optional)
                <input
                  type="number"
                  step="any"
                  name={k}
                  defaultValue={editing[k]}
                />
              </label>
            ))}
          </div>
          <div className="inline">
            <button className="primary" disabled={busy}>
              Save source
            </button>
            <button type="button" className="action" onClick={() => edit(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {cameras.map((c) => {
        const active = ["running", "starting"].includes(c.status);
        return (
          <div className="entry" key={c.id}>
            <div>
              <strong>{c.name}</strong>
              <small>
                {c.junctionId} ·{" "}
                {c.status === "failed" && live
                  ? "Connection failed. Check camera URL and network."
                  : c.status}
                {c.lastProcessedAt ? " · " + stamp(c.lastProcessedAt) : ""}
              </small>
            </div>
            <div className="inline">
              {live && (
                <button
                  className="action"
                  disabled={busy || (!active && !c.configured)}
                  onClick={() =>
                    action("stream/" + (active ? "stop" : "start"), {
                      cameraId: c.id,
                    })
                  }
                >
                  {active ? <Square /> : <Play />}
                  {active ? "Stop" : "Start"}
                </button>
              )}
              <button
                disabled={active || busy}
                aria-label={"Edit " + c.name}
                className="action"
                onClick={() => start(c)}
              >
                <Pencil />
              </button>
              <button
                disabled={active || busy}
                className="action"
                aria-label={"Remove " + c.name}
                onClick={() => {
                  if (
                    confirm(
                      "Remove this source? Historical records will remain.",
                    )
                  )
                    action("cameras/" + c.id, {}, "DELETE");
                }}
              >
                <Trash2 />
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
function Chart({ title, children }) {
  return (
    <div className="vdChart">
      <h3>{title}</h3>
      <ResponsiveContainer width="100%" height={210}>
        {children}
      </ResponsiveContainer>
    </div>
  );
}
function Trends({ live, type, tick, roads }) {
  const [range, change] = useState(7),
    [data, set] = useState(),
    [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    const q =
      "?sourceType=" + type + "&from=" + (Date.now() - range * 86400000);
    Promise.all([
      request("summary" + q),
      request("history" + q + "&bucket=" + (range === 1 ? "hour" : "day")),
    ])
      .then(([summary, series]) => {
        if (active) {
          set({ summary, series });
          fail("");
        }
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [tick, range, type]);
  const { summary: s, series } = data || {};
  const bars = (name, values, route = false) => (
    <Chart title={name}>
      <BarChart
        layout="vertical"
        data={Object.entries(values).map(([label, value]) => ({
          name: route
            ? roads.find((r) => r.roadSegmentId === label)?.route || label
            : label,
          value,
        }))}
      >
        <XAxis type="number" allowDecimals={false} />
        <YAxis
          dataKey="name"
          type="category"
          width={route ? 135 : 99}
          tick={{ fontSize: 11 }}
        />
        <Tooltip />
        <Bar
          dataKey="value"
          name="Vehicles"
          fill="#3170eb"
          radius={[0, 6, 6, 0]}
        />
      </BarChart>
    </Chart>
  );
  const pie = Object.entries(s?.distribution || {}).map(([name, value], i) => ({
    name,
    value,
    fill: palette[i % palette.length],
  }));
  return (
    <section className="panel">
      <div className="panelTitle">
        <h2>
          <ChartColumn />
          Vehicle analytics
        </h2>
        <div className="segments">
          {[1, 7, 30].map((d) => (
            <button
              key={d}
              className={range === d ? "sel" : ""}
              onClick={() => {
                if (d !== range) {
                  set(null);
                  change(d);
                }
              }}
            >
              {d === 1 ? "24h" : d + "d"}
            </button>
          ))}
        </div>
      </div>
      <Source live={live} />
      {error ? (
        <p role="alert">{error}</p>
      ) : !s ? (
        <p>Loading observations…</p>
      ) : !series.length ? (
        <p>No observations in this period.</p>
      ) : (
        <>
          <p>
            {live
              ? "Currently visible across active sources"
              : "Unique tracks summed across videos"}{" "}
            · <strong>{s.total}</strong> · {s.records}{" "}
            {live ? "active snapshots" : "recordings"}
          </p>
          <div className="vdLayout">
            {pie.length > 0 && (
              <div>
                <Chart title="Category distribution">
                  <PieChart>
                    <Pie
                      data={pie}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={50}
                      outerRadius={88}
                      isAnimationActive={false}
                    />
                    <Tooltip />
                  </PieChart>
                </Chart>
                <div className="inline">
                  {pie.map((v) => (
                    <span key={v.name}>
                      <i style={{ background: v.fill }} /> {v.name} · {v.value}
                    </span>
                  ))}
                </div>
              </div>
            )}
            <Chart
              title={
                live
                  ? "Mean visible per snapshot"
                  : "Tracked vehicles by upload time"
              }
            >
              <AreaChart data={series}>
                <CartesianGrid strokeDasharray="3 4" />
                <XAxis
                  dataKey="timestamp"
                  tickFormatter={(t) =>
                    new Date(t).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                      ...(range === 1
                        ? { hour: "numeric" }
                        : { day: "numeric", month: "short" }),
                    })
                  }
                />
                <YAxis width={36} />
                <Tooltip labelFormatter={stamp} />
                <Area
                  dataKey="total"
                  stroke="#16a681"
                  fill="#16a681"
                  fillOpacity={0.18}
                  dot
                  isAnimationActive={false}
                />
              </AreaChart>
            </Chart>
            {bars("Count by junction", s.junctions)}
            {bars("Count by route", s.routes, true)}
          </div>
          <h3>Latest density by junction</h3>
          {Object.entries(s.densityByJunction).map(([name, value]) => (
            <div className="panelTitle" key={name}>
              <strong>{name}</strong>
              {density(value)}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
export default function VehicleDetection() {
  const [live, tab] = useState(false),
    [status, model] = useState(),
    [jobs, list] = useState([]),
    [cams, sources] = useState([]),
    [selected, select] = useState(""),
    [job, view] = useState(),
    [error, fail] = useState(""),
    [tick, update] = useState(0),
    [connected, online] = useState(false);
  const refresh = () => update((v) => v + 1);
  useEffect(() => {
    const socket = io({
      transports: ["websocket", "polling"],
      tryAllTransports: true,
    });
    socket.on("connect", () => {
      online(true);
      refresh();
    });
    socket.on("disconnect", () => online(false));
    socket.on("vehicle:job-progress", (j) => {
      list((a) =>
        [j, ...a.filter((v) => v.id !== j.id)].sort(
          (a, b) => b.created - a.created,
        ),
      );
      if (j.status === "failed") refresh();
    });
    socket.on("vehicle:counts-updated", refresh);
    const interval = setInterval(() => {
      if (!document.hidden) refresh();
    }, 12000);
    return () => {
      clearInterval(interval);
      socket.close();
    };
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([request("status"), request("cameras"), request("jobs")])
      .then(([s, c, j]) => {
        if (active) {
          model(s);
          sources(c);
          list(j);
          select((v) => v || j[0]?.id || "");
          fail("");
        }
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [tick]);
  const current = jobs.find((v) => v.id === selected);
  useEffect(() => {
    if (
      !current ||
      connected ||
      !["queued", "processing"].includes(current.status)
    )
      return;
    const t = setInterval(
      () =>
        request("jobs")
          .then(list)
          .catch(() => {}),
      3000,
    );
    return () => clearInterval(t);
  }, [current?.status, connected, selected]);
  useEffect(() => {
    let active = true;
    view(null);
    if (current?.status === "completed")
      request("jobs/" + selected)
        .then((v) => {
          if (active) view(v);
        })
        .catch((e) => fail(e.message));
    return () => {
      active = false;
    };
  }, [selected, current?.status]);
  const type = live ? "live_cctv" : "uploaded_video";
  return (
    <div className="vd stack">
      <div className="panelTitle">
        <div className="segments">
          {["Video upload", "Live CCTV"].map((name, i) => (
            <button
              key={name}
              className={live === !!i ? "sel" : ""}
              onClick={() => tab(!!i)}
            >
              {name}
            </button>
          ))}
        </div>
        <button className="action" onClick={refresh}>
          <RefreshCw />
          {status?.loaded
            ? "YOLO · " +
              status.device +
              " · " +
              (connected ? "Connected" : "Polling")
            : "Refresh model status"}
        </button>
      </div>
      {(error || status?.error) && (
        <div role="alert" className="warning">
          {error || status.error}
        </div>
      )}
      {!status ? (
        !error && <p>Connecting to YOLO…</p>
      ) : (
        <>
          {!live && (
            <div className="vdLayout">
              <Upload
                status={status}
                cameras={cams}
                job={current}
                uploaded={(j) => {
                  list((a) => [j, ...a.filter((v) => v.id !== j.id)]);
                  select(j.id);
                  refresh();
                }}
              />
              <section className="panel">
                <h2>
                  <FileVideo />
                  Recordings
                </h2>
                <Source />
                <div className="vdHistory">
                  {jobs.map((j) => (
                    <button
                      key={j.id}
                      aria-pressed={j.id === selected}
                      onClick={() => select(j.id)}
                    >
                      <Badge />
                      <strong>{j.videoName}</strong>
                      <small>
                        {stamp(j.created)} · {j.status}{" "}
                        {j.status === "processing" && j.progress != null
                          ? j.progress + "%"
                          : ""}
                      </small>
                    </button>
                  ))}
                </div>
                {!jobs.length && (
                  <p>
                    Upload a recording to see tracked vehicles and annotated
                    frames.
                  </p>
                )}
                {current?.error && <p role="alert">{current.error}</p>}
              </section>
            </div>
          )}
          {!live && job?.id === selected && <Result key={selected} job={job} />}
          <Sources
            key={type}
            type={type}
            status={status}
            cameras={cams.filter((c) => c.sourceType === type)}
            refresh={refresh}
            live={live}
          />
          <Trends
            key={type + "chart"}
            type={type}
            roads={status.roads}
            live={live}
            tick={tick}
          />
        </>
      )}
    </div>
  );
}
