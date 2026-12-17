import React, { useState, useEffect } from "react";
import {
  Plus,
  Minus,
  Scan,
  Layers,
  TriangleAlert,
  Construction,
  Car,
  ChartNoAxesCombined,
} from "lucide-react";
import { places } from "./engine.mjs";
import { center as origin, zoomLevel, cityName } from "./location.mjs";
import { defaultPair, master } from "./locations.mjs";
const tones = ["#20b979", "#ffad30", "#f05e51"];
export function City() {
  return <image width="1000" height="720" href="/streets.svg" />;
}
function frame(pts, z, width, height, center, baseZoom) {
  const xy = (center ? [center] : pts).map(([a, b]) => [
    b / 360,
    -Math.asinh(Math.tan((a * Math.PI) / 180)) / (2 * Math.PI),
  ]);
  const bounds = [0, 1].map((i) => {
    let v = xy.map((p) => p[i]);
    return [Math.min(...v), Math.max(...v)];
  });
  const [[l, r], [t, b]] = bounds,
    x = (l + r) / 2,
    y = (t + b) / 2;
  const zoom = Math.max(
    1,
    Math.min(
      20,
      (center
        ? baseZoom
        : Math.floor(
            Math.log2(
              Math.min((width * 0.77) / (r - l), (height * 0.6) / (b - t)) /
                256,
            ),
          )) + z,
    ),
  );
  const k = 256 * 2 ** zoom;
  return {
    zoom,
    pan: (dx, dy) => [
      Math.max(
        -85,
        Math.min(
          85,
          (Math.atan(Math.sinh(-2 * Math.PI * (y - dy / k))) * 180) / Math.PI,
        ),
      ),
      ((360 * (x - dx / k) + 540) % 360) - 180,
    ],
    url:
      "/api/map?lat=" +
      (Math.atan(Math.sinh(-2 * Math.PI * y)) * 180) / Math.PI +
      "&lng=" +
      360 * x +
      "&z=" +
      zoom,
    project: ([a, b]) => [
      width / 2 + k * (b / 360 - x),
      height / 2 +
        k * (-Math.asinh(Math.tan((a * Math.PI) / 180)) / (2 * Math.PI) - y),
    ],
  };
}
export default function MapView({
  home = false,
  data,
  id,
  select,
  alerts,
  forecast,
  demo,
  trip,
  corridors,
  navigation,
  api,
}) {
  const [pan, move] = useState(null),
    [offset, shift] = useState([0, 0]);
  const drag = React.useRef(null);
  const exploring = !!(home || corridors || !navigation);
  const reset = () => {
    move(null);
    shift([0, 0]);
    zoom(0);
  };
  const [heat, rows] = useState(null);
  const container = React.useRef(null);
  const [bounds, resize] = useState(null);
  const [loaded, ready] = useState(null);
  useEffect(() => {
    if (demo) return;
    const panel = container.current;
    let timer;
    function measure() {
      clearTimeout(timer);
      if (document.hidden || !panel.clientWidth || !panel.clientHeight) return;
      timer = setTimeout(() => {
        const { clientWidth: w, clientHeight: h } = panel;
        if (!document.hidden && w && h)
          resize((prev) => (prev?.[0] === w && prev[1] === h ? prev : [w, h]));
      }, 160);
    }
    function restore() {
      if (!document.hidden) fail("");
      measure();
    }
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    document.addEventListener("visibilitychange", restore);
    window.addEventListener("pageshow", restore);
    window.addEventListener("online", restore);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", restore);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("online", restore);
      clearTimeout(timer);
    };
  }, [demo]);
  const [z, zoom] = useState(0),
    [layer, set] = useState(1),
    [failed, fail] = useState("");
  const options = data?.options || [{ pts: defaultPair.map((n) => places[n]) }];
  const heatMode = !demo && layer === 2;
  useEffect(() => {
    if (!heatMode) return;
    let active = true;
    const load = () =>
      api("heat")
        .then((v) => active && rows(v))
        .catch(() => active && rows([]));
    load();
    const timer = setInterval(load, 300000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [heatMode]);
  const provider =
    heatMode && heat?.length ? heat[0].provider : options[id].provider;
  const [w, h] = bounds || [640, 520];
  const tom = provider === "TomTom";
  const scale = tom
    ? Math.min(1280 / Math.max(w, h), Math.max(1, 580 / w))
    : 640 / Math.max(w, h);
  const dimension = (n) => Math.max(tom ? 128 : 1, Math.round(n * scale));
  const targetWidth = dimension(w),
    targetHeight = dimension(h);
  const current = options[id];
  const target = demo
    ? null
    : frame(
        heatMode && heat?.length
          ? heat.map((r) => r.point)
          : options.flatMap((r) => r.pts),
        z,
        targetWidth,
        targetHeight,
        pan?.center || (home || corridors ? origin : navigation?.center),
        pan?.zoom ?? (home || corridors ? zoomLevel : 15),
      );
  const mapUrl = demo
    ? ""
    : target.url +
      "&provider=" +
      provider +
      "&width=" +
      targetWidth +
      "&height=" +
      targetHeight;
  // Keep the previous image and its projection together until the replacement loads.
  const active = !demo && loaded?.provider === provider ? loaded : null;
  const pending =
    !demo && bounds && active?.url !== mapUrl && failed !== mapUrl
      ? {
          provider,
          width: targetWidth,
          height: targetHeight,
          ...target,
          url: mapUrl,
        }
      : null;
  const { width, height } = active || {
    width: targetWidth,
    height: targetHeight,
  };
  const project = demo ? (p) => p : (active || target).project;
  const pts = current.pts.map(project);
  const labels = [];
  const badges = [];
  const size = 1.23 ** z;
  const showing = demo || !!active;
  useEffect(() => fail(""), [mapUrl]);
  return (
    <section
      ref={container}
      aria-busy={!demo && (!bounds || !!pending)}
      className={
        "map " + (demo ? "" : provider === "TomTom" ? "tom" : "google")
      }
    >
      <svg
        className="city"
        style={exploring ? { touchAction: "none", cursor: "grab" } : {}}
        onPointerDown={(e) => {
          if (!exploring || e.button !== 0) return;
          drag.current = [e.clientX, e.clientY];
        }}
        onPointerMove={(e) => {
          if (
            drag.current &&
            Math.hypot(
              e.clientX - drag.current[0],
              e.clientY - drag.current[1],
            ) > 5
          ) {
            e.currentTarget.setPointerCapture(e.pointerId);
            e.currentTarget.style.transform =
              "translate(" +
              (e.clientX - drag.current[0]) +
              "px," +
              (e.clientY - drag.current[1]) +
              "px)";
          }
        }}
        onPointerCancel={(e) => {
          drag.current = null;
          e.currentTarget.style.transform = "";
        }}
        onPointerUp={(e) => {
          const start = drag.current;
          drag.current = null;
          e.currentTarget.style.transform = "";
          if (!start) return;
          const dx = e.clientX - start[0],
            dy = e.clientY - start[1],
            svg = e.currentTarget;
          if (Math.hypot(dx, dy) < 5) return;
          if (demo) {
            const scale = svg.getScreenCTM().a;
            shift(([x, y]) => [x + dx / scale, y + dy / scale]);
            return;
          }
          const view = active || target;
          move({
            center: view.pan(
              (dx * width) / svg.clientWidth,
              (dy * height) / svg.clientHeight,
            ),
            zoom: view.zoom - z,
          });
        }}
        viewBox={demo ? "0 0 1000 720" : "0 0 " + width + " " + height}
        preserveAspectRatio={"xMidYMid meet"}
      >
        <defs>
          <clipPath id="mapBounds">
            <rect width={width} height={height} />
          </clipPath>
        </defs>
        <g
          clipPath={demo ? undefined : "url(#mapBounds)"}
          transform={
            demo
              ? "translate(" +
                offset.join(" ") +
                ") translate(500 360) scale(" +
                size +
                ") translate(-500 -360)"
              : ""
          }
        >
          {demo ? (
            <City layer={layer} />
          ) : (
            [active, pending]
              .filter(Boolean)
              .map((req) => (
                <image
                  key={req.url}
                  href={req.url}
                  width={req.width}
                  height={req.height}
                  opacity={req === active ? 1 : 0}
                  pointerEvents="none"
                  onError={() => fail(req.url)}
                  onLoad={() => ready(req)}
                />
              ))
          )}
          {showing && (home || corridors || (demo && !navigation)) && (
            <g pointerEvents="none">
              {master.junctions.map(({ name, point }, i) => {
                const [x, y] = demo ? places[name] : project(point);
                return (
                  <g
                    key={name}
                    data-junction={name}
                    transform={"translate(" + x + " " + y + ")"}
                  >
                    <title>{name}</title>
                    <circle
                      r={demo ? 5 : 3.2}
                      stroke="white"
                      strokeWidth="1.6"
                      fill="#155ebe"
                    />
                    {demo && [0, 1, 2, 3, 6, 7, 8, 12, 14].includes(i) && (
                      <text className="minor" y={-11}>
                        {name}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          )}
          {showing &&
            corridors &&
            corridors.rows.map((row, i) => {
              const [x, py] = project(row.point);
              let y = py;
              const scale = demo ? 1.65 : 1;
              while (
                labels.some(
                  ([a, b]) =>
                    Math.abs(x - a) < 46 * scale &&
                    Math.abs(y - b) < 25 * scale,
                )
              )
                y += 26 * scale;
              labels.push([x, y]);
              const color =
                row.score >= 60
                  ? "#ef4857"
                  : row.score >= 35
                    ? "#ee9b1b"
                    : "#06a476";
              badges.push(
                <g
                  key={row.zone}
                  style={{ cursor: "pointer" }}
                  onClick={() => corridors.choose(i)}
                >
                  <title>{row.zone + " · " + row.score + "%"}</title>{" "}
                  {py !== y && (
                    <line
                      x1={x}
                      x2={x}
                      y1={py}
                      y2={y}
                      stroke={color}
                      strokeWidth={2}
                    />
                  )}
                  <g
                    transform={
                      "translate(" +
                      x +
                      " " +
                      y +
                      ") scale(" +
                      (demo ? 1.65 : 1) +
                      ")"
                    }
                  >
                    <rect
                      x="-21"
                      y="-11"
                      width="42"
                      height="22"
                      rx="10"
                      fill={i === corridors.selected ? "#172945" : "white"}
                      stroke={color}
                      strokeWidth="2"
                    />
                    <text
                      textAnchor="middle"
                      y="4"
                      fontSize="12"
                      fontWeight="700"
                      fill={i === corridors.selected ? "white" : "#172945"}
                    >
                      {row.score}%
                    </text>
                  </g>
                </g>,
              );
              return (
                <g
                  key={row.zone}
                  onClick={() => corridors.choose(i)}
                  style={{ cursor: "pointer" }}
                >
                  <title>{row.zone + " · " + row.score + "%"}</title>
                  {corridors.heat ? (
                    <>
                      <defs>
                        <radialGradient id={"hot" + i}>
                          <stop stopColor={color} stopOpacity=".95" />
                          <stop offset="1" stopColor={color} stopOpacity="0" />
                        </radialGradient>
                      </defs>
                      <circle
                        cx={x}
                        cy={py}
                        r={demo ? 120 : 70}
                        fill={"url(#hot" + i + ")"}
                      />
                    </>
                  ) : (
                    [9, 5].map((w) => (
                      <polyline
                        key={w}
                        fill="none"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        stroke={w === 9 ? "white" : color}
                        strokeWidth={
                          (w + (i === corridors.selected ? 2 : 0)) *
                          (demo ? 1.45 : 1)
                        }
                        points={row.pts.map(project).join(" ")}
                      />
                    ))
                  )}
                </g>
              );
            })}
          {badges}
          {showing &&
            heatMode &&
            heat?.map(({ point, score, zone }, i) => {
              const [x, y] = project(point),
                tone = tones[score >= 60 ? 2 : score >= 35 ? 1 : 0];
              return (
                <g key={zone} transform={"translate(" + x + " " + y + ")"}>
                  <title>{zone}</title>
                  <defs>
                    <radialGradient id={"heat" + i}>
                      <stop stopColor={tone} />
                      <stop offset="1" stopColor={tone} stopOpacity="0" />
                    </radialGradient>
                  </defs>
                  <circle r="60" fill={"url(#heat" + i + ")"} />
                  <text y="5" textAnchor="middle" className="place">
                    {score}%
                  </text>
                </g>
              );
            })}
          <g
            visibility={
              corridors || heatMode || !showing ? "hidden" : "visible"
            }
          >
            {layer === 1 &&
              data?.traffic?.map(({ line, severity }, i) => (
                <polyline
                  key={i}
                  points={line.map(project).join(" ")}
                  fill="none"
                  stroke={tones[severity >= 3 ? 2 : 1]}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  opacity=".84"
                />
              ))}
            {options.map(
              (r, i) =>
                i !== id && (
                  <g
                    key={i}
                    onClick={() => select(i)}
                    style={{ cursor: "pointer" }}
                  >
                    {[12, 7].map((w) => (
                      <polyline
                        key={w}
                        points={r.pts.map(project).join(" ")}
                        fill="none"
                        stroke={w === 12 ? "white" : "#889dbc"}
                        strokeWidth={demo ? w : w * 0.65}
                        strokeLinejoin="round"
                      />
                    ))}
                  </g>
                ),
            )}
            {[16, 11, 6].map((w) => (
              <polyline
                key={w}
                points={pts.join(" ")}
                fill="none"
                stroke={w === 16 ? "white" : w === 11 ? "#154acd" : "#3984ff"}
                strokeWidth={demo ? w : w * 0.61}
                strokeLinejoin="round"
              />
            ))}
            {!demo &&
              layer > 0 &&
              current.segments?.map((s, i) => (
                <polyline
                  key={i}
                  points={pts
                    .slice(
                      s.startPolylinePointIndex || 0,
                      s.endPolylinePointIndex + 1,
                    )
                    .join(" ")}
                  fill="none"
                  stroke={
                    tones[["NORMAL", "SLOW", "TRAFFIC_JAM"].indexOf(s.speed)]
                  }
                  strokeWidth={layer === 2 ? 22 : 3}
                  opacity={layer === 2 ? 0.45 : 1}
                />
              ))}
            {data?.alerts?.map(({ point, name, category }, i) => {
              if (!demo && category === 6) return null;
              const [x, y] = project(point),
                Icon =
                  category === 8 || (demo && i === 1)
                    ? Construction
                    : demo && i === 2
                      ? Car
                      : TriangleAlert;
              return (
                <g
                  key={i}
                  onClick={alerts}
                  className="marker"
                  transform={
                    "translate(" +
                    x +
                    " " +
                    y +
                    ") scale(" +
                    (demo ? 1 : 0.65) +
                    ")"
                  }
                >
                  <title>{name}</title>
                  <circle r="18" fill="white" />
                  <circle r="15" fill={i === 1 ? "#ed9419" : "#ec5353"} />
                  <Icon x="-10" y="-10" size="20" color="white" />
                </g>
              );
            })}
            {pts.length > 1 &&
              !corridors &&
              [pts[0], pts.at(-1)].map(([x, y], i) => (
                <g
                  key={i}
                  transform={
                    "translate(" +
                    x +
                    " " +
                    y +
                    ") scale(" +
                    (demo ? 1 : 0.7) +
                    ")"
                  }
                  className="marker"
                >
                  {i ? (
                    <path
                      d="M0 0Q-21 -23 -21 -35A21 21 0 1 1 21 -35Q21 -23 0 0"
                      fill="#f04f50"
                      stroke="white"
                      strokeWidth="3"
                    />
                  ) : (
                    <circle
                      r="18"
                      fill="#2768ed"
                      stroke="white"
                      strokeWidth="5"
                    />
                  )}
                  <circle cy={i ? -35 : 0} r="7" fill="white" />
                  {demo && (
                    <text className="place" y={i ? -69 : 42}>
                      {trip[i]}
                    </text>
                  )}
                </g>
              ))}
            {navigation?.point && (
              <g
                aria-label="Trip position"
                transform={
                  "translate(" +
                  project(navigation.point).join(" ") +
                  ") scale(" +
                  (demo ? 1.5 : 1) +
                  ")"
                }
              >
                <circle r="23" fill="#2467ef" opacity=".19" />
                {Number.isFinite(navigation.heading) ? (
                  <path
                    aria-label="Travel direction"
                    transform={"rotate(" + navigation.heading + ")"}
                    d="M0 -20L15 14L0 8L-15 14Z"
                    stroke="white"
                    strokeWidth="3"
                    strokeLinejoin="round"
                    fill="#165bf2"
                  />
                ) : (
                  <circle
                    r="11"
                    fill="#2065e8"
                    stroke="white"
                    strokeWidth="3"
                  />
                )}
              </g>
            )}
            {!navigation &&
              demo &&
              data &&
              options.map((r, i) => {
                const [x, y] = r.pts[Math.floor(r.pts.length / 2)];
                return (
                  <g
                    key={i}
                    className="marker"
                    onClick={() => select(i)}
                    transform={
                      "translate(" +
                      x +
                      " " +
                      (y + (i === 2 ? 28 : i === 0 ? -48 : -25)) +
                      ")"
                    }
                  >
                    <rect
                      x="-44"
                      y="-17"
                      width="88"
                      height="34"
                      rx="10"
                      fill={id === i ? "#225de3" : "white"}
                    />
                    <text
                      textAnchor="middle"
                      y="6"
                      fontSize="17"
                      fontWeight="700"
                      fill={id === i ? "white" : "#26344c"}
                    >
                      {r.min} min
                    </text>
                  </g>
                );
              })}
          </g>
        </g>
      </svg>
      {exploring && (
        <button
          className="cityReset"
          onClick={() => {
            reset();
            if (!demo) move({ center: origin, zoom: zoomLevel });
          }}
        >
          Recenter to {cityName}
        </button>
      )}
      {exploring && (
        <small className="osmCredit">
          {demo ? "DEMO DATA · " : ""}© OpenStreetMap contributors
        </small>
      )}
      {!showing && failed !== mapUrl && (
        <div className="mapError float" role="status">
          Loading {provider} map…
        </div>
      )}
      {provider === "TomTom" && <small className="credit">© TomTom</small>}
      {heatMode && (
        <div className="heatTitle float">
          {!heat
            ? "Loading…"
            : heat.length
              ? cityName + " · " + heat.length + " corridors"
              : "Heatmap unavailable"}
        </div>
      )}
      {!navigation && !home && (
        <div className="layers float">
          {["Map", "Traffic", "Heatmap"].map((v, i) => (
            <button
              key={i}
              className={layer === i ? "active" : ""}
              onClick={() => {
                if ((i === 2) !== (layer === 2)) zoom(0);
                set(i);
              }}
            >
              {!i && <Layers size={16} />}
              {v}
            </button>
          ))}
        </div>
      )}
      {!demo && failed === mapUrl && (
        <div className="mapError float">
          {provider} map unavailable.{" "}
          <button onClick={() => fail("")}>Retry map</button>
        </div>
      )}
      {(!navigation || home) && (
        <>
          {" "}
          <div className="zoom float">
            <button
              aria-label="Zoom in"
              disabled={z >= 3}
              onClick={() => zoom((v) => Math.min(3, v + 1))}
            >
              <Plus />
            </button>
            <button
              aria-label="Zoom out"
              disabled={z <= -3}
              onClick={() => zoom((v) => Math.max(-3, v - 1))}
            >
              <Minus />
            </button>
            <button aria-label="Fit map" onClick={reset}>
              <Scan />
            </button>
          </div>
          {layer > 0 && !home && (
            <div className="legend float">
              {(provider === "TomTom" && layer === 1
                ? ["Route", "Delay", "Heavy"]
                : ["Clear", "Moderate", "Heavy"]
              ).map((v, i) => (
                <span key={i}>
                  <i
                    style={{ background: v === "Route" ? "#2263ee" : tones[i] }}
                  />
                  {v}
                </span>
              ))}
            </div>
          )}
          {forecast && (
            <button className="forecast float" onClick={forecast}>
              <ChartNoAxesCombined size={18} /> AI forecast
            </button>
          )}
        </>
      )}
    </section>
  );
}
