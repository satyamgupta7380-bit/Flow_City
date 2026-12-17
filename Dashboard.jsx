import {
  center as defaultCity,
  cityName,
  forecastNote,
  inside,
} from "./location.mjs";
import {
  Jump,
  EmergencyPanel,
  Forecast,
  TrafficList,
  ReportSummary,
  Preview,
} from "./AuthorityUI.jsx";
import "./vehicle.css";
import React, { useEffect, useRef, useState } from "react";
import {
  House,
  Video,
  LayoutDashboard,
  Route,
  Map as MapIcon,
  Sparkles,
  History,
  Bookmark,
  CalendarClock,
  MapPin,
  TriangleAlert,
  ShieldCheck,
  Bell,
  Car,
  Settings,
  Layers,
  Construction,
  Siren,
  Megaphone,
  ChartNoAxesCombined,
  Sun,
  Moon,
  Menu,
  X,
  ChevronRight,
  ArrowRight,
  ArrowUpRight,
  Plus,
  Trash2,
  LocateFixed,
  GraduationCap,
  BriefcaseBusiness,
  Search,
  CloudSun,
  Leaf,
  Fuel,
  Milestone,
  Clock3,
  Activity,
  Users,
  Download,
  RefreshCw,
  Check,
  Radio,
  Navigation,
  MapPinned,
  Phone,
  ShieldPlus,
  Wind,
  CircleParking,
  Zap,
  Hospital,
} from "lucide-react";
import { Address, Contact } from "./PlannerTools.jsx";
import MapView from "./Map.jsx";
import { TeamInbox, smsText } from "./TeamInbox.jsx";
import "./dashboard.css";
import { IncidentDesk, sortCases } from "./IncidentDesk.jsx";
import { bestTime } from "./outlook.mjs";
import { hi, tr } from "./language.mjs";
const customers = [
  ["Home", House],
  ["Route planner", Route],
  ["Live traffic", MapIcon],
  ["AI assistant", Sparkles],
  ["My trips", History],
  ["Saved places", Bookmark],
  ["Scheduled trips", CalendarClock],
  ["Nearby services", MapPin],
  ["Report incident", TriangleAlert],
  ["Safety centre", ShieldCheck],
  ["Notifications", Bell],
  ["My vehicle", Car],
  ["Profile & settings", Settings],
];
const VehicleDetection = React.lazy(() => import("./VehicleDetection.jsx"));
function VehicleOverview({ ctx }) {
  const [summary] = useLoad(
    () =>
      Promise.all(
        ["uploaded_video", "live_cctv"].map((t) =>
          ctx.api("admin/vehicle-detection/summary?sourceType=" + t),
        ),
      ),
    [],
    30000,
  );
  return (
    <section className="panel">
      <div className="panelTitle">
        <h2>
          <Video />
          Vehicle detection
        </h2>
        <Action onClick={() => ctx.go("Vehicle Detection")}>
          Open <ArrowUpRight />
        </Action>
      </div>
      <div className="split">
        {["Uploaded / Sample Video", "Live CCTV"].map((label, i) => (
          <div key={label}>
            <strong className={"vdBadge" + (i ? " live" : "")}>{label}</strong>
            <p>
              {summary?.[i].total ?? "—"}{" "}
              {i ? "visible now" : "unique tracks across videos"} ·{" "}
              {summary?.[i].active ?? "—"} active sources
            </p>
            <small>
              {i
                ? "Requires external CCTV/RTSP setup"
                : "Detection from uploaded video, not live traffic"}
            </small>
          </div>
        ))}
      </div>
    </section>
  );
}
const staff = [
  ["Overview", LayoutDashboard],
  ["Live traffic", MapIcon],
  ["Congestion heatmap", Layers],
  ["Incident management", TriangleAlert],
  ["Team inbox", Bell],
  ["Road closures", Construction],
  ["AI traffic insights", Sparkles],
  ["Emergency alerts", Siren],
  ["Public announcements", Megaphone],
  ["Analytics & reports", ChartNoAxesCombined],
  ["Route planner", Route],
  ["Profile & settings", Settings],
];

const nowText = (t) =>
  new Date(t).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
const colour = (x) => (x >= 60 ? "red" : x >= 35 ? "amber" : "green");
const averages = (rows) =>
  rows.length
    ? Math.round(rows.reduce((a, r) => a + r.score, 0) / rows.length)
    : null;
const money = (x) => "₹" + Math.round(x).toLocaleString("en-IN");
const form = (e) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
};
const Blank = ({ children }) => <div className="nothing">{children}</div>;
const Action = ({ children, ...props }) => (
  <button type="button" className="action" {...props}>
    {children}
  </button>
);
function Card({ title, action, children, extra = "" }) {
  return (
    <section className={"panel " + extra}>
      {title && (
        <div className="panelTitle">
          <h2>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
function Stat({ icon: Icon, label, value, tone = "blue" }) {
  return (
    <div className="stat">
      <span className={"symbol " + tone}>
        <Icon />
      </span>
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
      </div>
    </div>
  );
}
function useLoad(loader, deps, interval) {
  const [data, set] = useState(),
    [error, fail] = useState(""),
    [revision, tick] = useState(0);
  useEffect(() => {
    let alive = true,
      running = false;
    async function update() {
      if (running) return;
      running = true;
      try {
        const result = await loader();
        if (alive) {
          set(result);
          fail("");
        }
      } catch (e) {
        if (alive) fail(e.message);
      } finally {
        running = false;
      }
    }
    update();
    const timer =
      interval &&
      setInterval(() => {
        if (!document.hidden) update();
      }, interval);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [...deps, revision]);
  return [data, () => tick((n) => n + 1), error, set];
}
function CityTime() {
  const [now, set] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => set(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time className="cityTime" dateTime={now.toISOString()}>
      <Clock3 size={15} />
      {now.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })}{" "}
      IST
    </time>
  );
}
function CityMap({
  staffPortal = false,
  city,
  demo,
  heat = false,
  compact = false,
  go,
  refresh,
  err,
}) {
  const [mode, set] = useState(heat),
    [selected, choose] = useState(0);
  const rows = city?.rows || [],
    current = rows[selected] || rows[0];
  return (
    <Card
      extra={"cityCard" + (staffPortal && !compact ? " opsMap" : "")}
      title={cityName + " traffic"}
      action={
        <div className="segments">
          {["Traffic", "Heatmap"].map((v, i) => (
            <button
              key={v}
              className={!!i === mode ? "sel" : ""}
              aria-pressed={mode === !!i}
              onClick={() =>
                staffPortal && !compact
                  ? go(i ? "Congestion heatmap" : "Live traffic")
                  : set(!!i)
              }
            >
              {v}
            </button>
          ))}
        </div>
      }
    >
      {current ? (
        <>
          <div className={"cityCanvas " + (compact ? "smallMap" : "")}>
            <MapView
              demo={demo}
              data={{
                options: [
                  {
                    provider: current.provider,
                    pts: rows.flatMap((r) => r.pts),
                  },
                ],
              }}
              id={0}
              navigation={{}}
              corridors={{ rows, selected, choose, heat: mode }}
            />
            <div className="mapKey">
              <i />
              Clear
              <i />
              Moderate
              <i />
              Heavy
            </div>
          </div>
          <div className="mapInfo">
            <div>
              <strong>{current.zone}</strong>
              <small>
                {current.min} min · {current.score}% congestion ·{" "}
                {demo ? "Sample" : current.provider}
              </small>
            </div>
            {compact ? (
              <Action onClick={() => go("Live traffic")}>
                Expand <ArrowUpRight />
              </Action>
            ) : (
              <Action onClick={refresh}>
                <RefreshCw /> Refresh
              </Action>
            )}
          </div>
          {!compact && (
            <>
              <p>
                {nowText(city.time)} · Five-minute samples · {rows.length}{" "}
                monitored corridors
              </p>
              {staffPortal ? (
                <TrafficList
                  rows={rows}
                  selected={selected}
                  choose={choose}
                  heat={mode}
                />
              ) : (
                <div className="corridors">
                  {rows.map((r, i) => (
                    <button
                      key={r.zone}
                      className={selected === i ? "sel" : ""}
                      onClick={() => choose(i)}
                    >
                      {r.zone}
                      <b className={colour(r.score)}>{r.score}%</b>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      ) : (
        <Blank>{err || "Loading traffic…"}</Blank>
      )}
      {err && <Action onClick={refresh}>Retry traffic</Action>}
    </Card>
  );
}
function Feed({ items, empty = "No active alerts", manage }) {
  return items.length ? (
    items.map((r) => (
      <div className="entry" key={r.id}>
        <span
          className={"symbol " + (r.kind === "announcement" ? "blue" : "amber")}
        >
          {r.kind === "announcement" ? <Megaphone /> : <TriangleAlert />}
        </span>
        <div>
          <strong>
            {manage && r.priority && r.kind === "incident" && (
              <span className={"caseBadge " + r.priority}>{r.priority}</span>
            )}{" "}
            {r.category} · {r.area}
          </strong>
          <p>{r.detail}</p>
          <small>
            {r.status} · {nowText(r.updated)}
            {r.expires > 0 ? " · Until " + nowText(r.expires) : ""}
          </small>
          {manage && (
            <div className="inline">
              {(
                {
                  Pending: ["Verified", "Rejected"],
                  Verified: ["Resolved"],
                  Published: ["Withdrawn"],
                }[r.status] || []
              ).map((s) => (
                <Action key={s} onClick={() => manage(r.id, s)}>
                  {
                    {
                      Verified: "Verify",
                      Rejected: "Reject",
                      Resolved: "Resolve",
                      Withdrawn: "Withdraw",
                    }[s]
                  }
                </Action>
              ))}
            </div>
          )}
        </div>
      </div>
    ))
  ) : (
    <Blank>{empty}</Blank>
  );
}
function Trips({ items, plan }) {
  return items.length ? (
    items.map((t) => (
      <div className="entry" key={t.id}>
        <span className="symbol">
          <Route />
        </span>
        <div>
          <strong>{t.dest}</strong>
          <p>From {t.source}</p>
          {t.peak > 0 && (
            <p>
              Peak {t.peak} km/h · {t.overs} speed limit warnings
            </p>
          )}
          <small>
            {nowText(t.started)} · {t.outcome} ·{" "}
            {Math.max(1, Math.round((t.finished - t.started) / 60000))} min
          </small>
        </div>
        <div className="right">
          <strong>{t.km.toFixed(1)} km</strong>
          <small>
            {money(t.cost)} · {t.carbon.toFixed(1)} kg CO₂{" "}
            {t.units != null && (
              <>
                · {t.units.toFixed(2)} {t.unit} · ₹{t.toll} toll
              </>
            )}
          </small>
          <Action onClick={() => plan(t.dest)}>Go again</Action>
        </div>
      </div>
    ))
  ) : (
    <Blank>Your journeys will appear here after you end a trip.</Blank>
  );
}
function TravelStats({ history }) {
  const week = history.filter((t) => t.started > Date.now() - 7 * 86400000);
  const sum = (k) => week.reduce((n, t) => n + t[k], 0);
  return (
    <div className="metrics">
      <Stat icon={Route} label="Trips · 7 days" value={week.length} />
      <Stat
        icon={Milestone}
        label="Distance"
        value={sum("km").toFixed(1) + " km"}
        tone="purple"
      />
      <Stat
        icon={Fuel}
        label="Est. energy cost"
        value={money(sum("cost"))}
        tone="amber"
      />
      <Stat
        icon={Leaf}
        label="Est. tailpipe CO₂"
        value={sum("carbon").toFixed(1) + " kg"}
        tone="green"
      />
    </div>
  );
}
function Guidance({ rows, go }) {
  const best = [...rows]
    .filter((r) => r.next != null)
    .sort((a, b) => a.next - a.score - (b.next - b.score))[0];
  return (
    <Card
      extra="guide"
      title={
        <>
          <Sparkles /> AI travel tip
        </>
      }
      action={
        <Action onClick={() => go("AI assistant")}>
          Ask <ArrowRight />
        </Action>
      }
    >
      {best ? (
        <>
          <strong>{best.zone}</strong>
          <p>
            {best.next < best.score
              ? "If your schedule allows, consider leaving later."
              : "Consider leaving now if this is your route."}{" "}
            Congestion is estimated to change from {best.score}% to {best.next}%
            over the next hour.
          </p>
          <small>{forecastNote} · Sample daily profile</small>
        </>
      ) : (
        <p>Waiting for corridor forecasts.</p>
      )}
    </Card>
  );
}
function Home({ ctx }) {
  const {
    demo,
    go,
    api,
    gps,
    plan,
    desk,
    prefs,
    name,
    local,
    weather,
    city,
    places,
    staffPortal,
    locError,
    locate,
  } = ctx;
  const [to, edit] = useState("");
  const h = new Date().getHours();
  return (
    <>
      <section className="hero">
        <div className="heroText">
          <small>
            <MapPin size={15} />
            {demo
              ? cityName + " · DEMO DATA"
              : gps && inside(gps.point)
                ? gps.point.map((v) => v.toFixed(4)).join(", ")
                : cityName + " · City view"}{" "}
            {weather && (
              <>
                <CloudSun size={17} />
                {weather.temp}°C · {weather.wind} km/h wind
              </>
            )}
          </small>
          <h1>
            {hi
              ? "नमस्ते"
              : "Good " +
                (h < 12 ? "morning" : h < 17 ? "afternoon" : "evening")}
            , {name.split(" ")[0]}
          </h1>
          <p>{tr("Where are you headed today?")}</p>
          <form
            className="searchBox"
            onSubmit={(e) => {
              e.preventDefault();
              plan(to);
            }}
          >
            <Search />
            {demo ? (
              <select
                aria-label="Search destination"
                required
                value={to}
                onChange={(e) => edit(e.target.value)}
              >
                <option value="">Choose destination</option>
                {places.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            ) : (
              <Address
                api={api}
                label="Search destination"
                value={to}
                change={edit}
                placeholder="Search destination"
                near={gps?.point}
              />
            )}
            <button aria-label="Plan route">
              <ArrowRight />
            </button>
          </form>
          <div className="shortcuts">
            {[
              ["Home", House],
              ["Office", BriefcaseBusiness],
              ["College", GraduationCap],
            ].map(([n, Icon]) => {
              const saved = prefs.places.find(
                (p) => p.name.toLowerCase() === n.toLowerCase(),
              );
              return (
                <button
                  key={n}
                  onClick={() =>
                    saved ? plan(saved.address) : ctx.addPlace(n)
                  }
                >
                  <Icon />
                  {n}
                  {!saved && <Plus />}
                </button>
              );
            })}
          </div>
        </div>
        <button className="photoLink" onClick={() => go("Live traffic")}>
          <MapIcon size={18} />
          View city traffic
          <ArrowUpRight size={16} />
        </button>
      </section>
      {locError && (
        <div className="inline">
          <p>{locError}</p>
          <Action onClick={locate}>Retry GPS</Action>
        </div>
      )}
      <TravelStats history={desk.history} />
      <div className="split">
        <CityMap {...ctx} compact />
        <div className="stack">
          <Guidance rows={city?.rows || []} go={go} />
          <Card
            title="Nearby incidents"
            action={
              <Action onClick={() => go("Report incident")}>
                Report <Plus />
              </Action>
            }
          >
            {local?.length ? (
              local.slice(0, 3).map((r, i) => (
                <div key={i} className="entry">
                  <span className="symbol amber">
                    <TriangleAlert />
                  </span>
                  <div>
                    <strong>{r.name}</strong>
                    <small>{r.detail}</small>
                  </div>
                </div>
              ))
            ) : (
              <Blank>
                {ctx.localError ||
                  (!local
                    ? "Checking local roads…"
                    : "No nearby incidents reported.")}
              </Blank>
            )}
          </Card>
        </div>
      </div>
      <div className="split">
        <Card
          title="Recent trips"
          action={
            <Action onClick={() => go("My trips")}>
              View all <ChevronRight />
            </Action>
          }
        >
          <Trips items={desk.history.slice(0, 3)} plan={plan} />
        </Card>
        <Card
          title="City notices"
          action={
            <Action onClick={() => go("Notifications")}>All notices</Action>
          }
        >
          <Feed items={desk.feed.slice(0, 3)} />
        </Card>
      </div>
      <p>
        Weather by{" "}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          Open-Meteo
        </a>{" "}
        · {weather ? "Current conditions" : "Weather unavailable"} · Nearby
        reports use{" "}
        {demo
          ? "sample data"
          : gps && inside(gps.point)
            ? "your GPS area"
            : "central " + cityName}
        .
      </p>
    </>
  );
}

function PlaceField({
  ctx,
  value,
  change,
  optional = false,
  label = "Destination",
}) {
  return ctx.demo ? (
    <select
      required={!optional}
      aria-label={label}
      value={value}
      onChange={(e) => change(e.target.value)}
    >
      <option value="">Choose place</option>
      {ctx.places.map((v) => (
        <option key={v}>{v}</option>
      ))}
    </select>
  ) : (
    <div className="suggestField">
      <Address
        value={value}
        label={label}
        change={change}
        api={ctx.api}
        near={ctx.gps?.point}
        placeholder="Start typing an address"
      />
    </div>
  );
}
function Library({ ctx, schedule }) {
  const { prefs, save, plan, slot } = ctx,
    key = schedule ? "schedule" : "places",
    items = prefs[key];
  const [address, edit] = useState(""),
    [index, choose] = useState(-1);
  const item = items[index];
  const [outlook, setOutlook] = useState({});
  async function check(v) {
    const from = ctx.demo
      ? ctx.places.find((p) => p !== v.address)
      : ctx.gps?.value || ctx.input[0];
    const write = (s) =>
      setOutlook((prev) => ({ ...prev, [v.at + v.address]: s }));
    if (!from)
      return write(
        "Enable location or set your starting point in Route planner.",
      );
    const offset = Math.round((v.at - Date.now()) / 3600000);
    if (offset < 0 || offset > 24)
      return write("Check within 24 hours of departure.");
    write("Checking…");
    try {
      const r = await ctx.api("routes", { from, to: v.address });
      const f = r.forecast?.[r.preference || 0];
      if (!f) return write("Forecast unavailable.");
      const hours = [offset - 1, offset, offset + 1].filter(
        (i) => i >= 0 && i < f.length,
      );
      const best = hours.reduce((a, b) => (f[b] < f[a] ? b : a));
      write(
        "From " +
          (ctx.demo ? from : "your starting point") +
          " · Lowest nearby hourly estimate " +
          nowText(Date.now() + best * 3600000) +
          " · " +
          f[best] +
          "% congestion. Scheduled hour ~" +
          f[offset] +
          "%.",
      );
    } catch (e) {
      write(e.message);
    }
  }
  return (
    <div className="split">
      <Card title={schedule ? "Upcoming & past trips" : "Your shortcuts"}>
        {items.length ? (
          [...items]
            .sort((a, b) => (a.at || 0) - (b.at || 0))
            .map((v) => (
              <div className="entry" key={items.indexOf(v)}>
                <span className="symbol">
                  {schedule ? <Clock3 /> : <Bookmark />}
                </span>
                <div>
                  <strong>{v.name}</strong>
                  <p>{v.address}</p>
                  {schedule && (
                    <small>
                      {nowText(v.at)} · {v.at < Date.now() ? "Past" : "Planned"}
                    </small>
                  )}
                  <div className="inline">
                    <Action onClick={() => plan(v.address)}>Plan route</Action>
                    {schedule && v.at > Date.now() && (
                      <Action onClick={() => check(v)}>Best departure</Action>
                    )}
                    <Action
                      onClick={() => {
                        choose(items.indexOf(v));
                        edit(v.address);
                      }}
                    >
                      Edit
                    </Action>
                    <Action
                      aria-label={"Delete " + v.name}
                      onClick={async () => {
                        if (
                          await save({ [key]: items.filter((x) => x !== v) })
                        ) {
                          choose(-1);
                          edit("");
                        }
                      }}
                    >
                      <Trash2 />
                    </Action>
                  </div>
                  {schedule && (
                    <p role="status">
                      {outlook[v.at + v.address]} · {forecastNote}
                    </p>
                  )}
                </div>
              </div>
            ))
        ) : (
          <Blank>
            {schedule
              ? "Schedule a departure to see a reminder in Notifications."
              : "Save your home, office, college or a favourite place."}
          </Blank>
        )}
      </Card>
      <Card title={(item ? "Edit " : "Add ") + (schedule ? "trip" : "place")}>
        <form
          key={index}
          className="entryForm"
          onSubmit={async (e) => {
            const f = form(e);
            const v = {
              name: f.name.trim(),
              address,
              ...(schedule ? { at: new Date(f.at).getTime() } : {}),
            };
            const list = [...items];
            const i =
              index >= 0
                ? index
                : schedule
                  ? -1
                  : list.findIndex(
                      (p) => p.name.toLowerCase() === v.name.toLowerCase(),
                    );
            if (i >= 0) list[i] = v;
            else list.push(v);
            if (await save({ [key]: list })) {
              choose(-1);
              edit("");
            }
          }}
        >
          <label>
            Label
            <input
              name="name"
              required
              maxLength={50}
              defaultValue={item?.name || (!schedule ? slot : "")}
              placeholder={schedule ? "Morning commute" : "Home"}
            />
          </label>
          <PlaceField {...{ ctx, value: address, change: edit }} />
          {schedule && (
            <label>
              Departure time
              <input
                type="datetime-local"
                name="at"
                required
                defaultValue={
                  item
                    ? new Date(
                        item.at - new Date(item.at).getTimezoneOffset() * 60000,
                      )
                        .toISOString()
                        .slice(0, 16)
                    : ""
                }
              />
            </label>
          )}
          <button className="primary">
            Save {schedule ? "trip" : "place"}
          </button>
          {schedule && (
            <small>
              Reminders appear in the app 30 minutes before departure.
            </small>
          )}
        </form>
      </Card>
    </div>
  );
}
function Vehicle({ ctx }) {
  const [type, set] = useState(ctx.prefs.vehicle);
  const electric = type === "Electric";
  const defaults =
    type === ctx.prefs.vehicle
      ? ctx.prefs
      : {
          Petrol: { mileage: 14, price: 100, co2: 2.31 },
          Diesel: { mileage: 18, price: 90, co2: 2.68 },
          Electric: { mileage: 6, price: 8, co2: 0 },
        }[type];
  return (
    <Card title="Vehicle & running costs">
      <form
        className="entryForm"
        onSubmit={(e) => {
          const f = form(e);
          ctx.save({
            mode: f.mode,
            preference: +f.preference,
            vehicle: type,
            mileage: +f.mileage,
            price: +f.price,
            co2: +f.co2,
          });
        }}
      >
        <label>
          Vehicle
          <select name="mode" defaultValue={ctx.prefs.mode}>
            <option>Car</option>
            <option>Bike</option>
          </select>
        </label>
        <label>
          Preferred driving route
          <select name="preference" defaultValue={ctx.prefs.preference}>
            {["Fastest", "Safer", "Eco-friendly"].map((v, i) => (
              <option value={i} key={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Energy source
          <select value={type} onChange={(e) => set(e.target.value)}>
            {["Petrol", "Diesel", "Electric"].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <div key={type} className="entryForm">
          {[
            ["mileage", electric ? "Efficiency (km/kWh)" : "Mileage (km/L)"],
            ["price", electric ? "Electricity (₹/kWh)" : "Fuel price (₹/L)"],
            ["co2", electric ? "Tailpipe CO₂ (kg/kWh)" : "Tailpipe CO₂ (kg/L)"],
          ].map(([k, title]) => (
            <label key={k}>
              {title}
              <input
                required
                name={k}
                type="number"
                min={k === "mileage" ? 0.1 : 0}
                step="any"
                max={10000}
                defaultValue={defaults[k]}
              />
            </label>
          ))}
        </div>
        <small>
          Starting values are illustrative. Adjust them for your vehicle. Bike
          profiles use driving roads. Adjust mileage manually. Add tolls in
          Route planner. Estimates exclude charging losses and upstream
          emissions.
        </small>
        <button className="primary">Save vehicle</button>
      </form>
    </Card>
  );
}
const serviceIcons = {
  parking: CircleParking,
  gas_station: Fuel,
  electric_vehicle_charging_station: Zap,
  hospital: Hospital,
  police: ShieldCheck,
};
function Nearby({ ctx }) {
  const [kind, set] = useState("parking");
  const PlaceIcon = serviceIcons[kind];
  const [items, reload, error] = useLoad(
    () =>
      ctx.api("local", {
        point: ctx.gps && inside(ctx.gps.point) ? ctx.gps.point : defaultCity,
        type: kind,
      }),
    [kind, ctx.gps],
  );
  return (
    <Card
      title="Find a stop"
      action={
        <Action onClick={reload}>
          <RefreshCw /> Refresh
        </Action>
      }
    >
      <p>
        {ctx.gps && inside(ctx.gps.point)
          ? "Within 10 km of your GPS position"
          : "Around central " + cityName}
      </p>
      <div className="inline">
        {Object.entries({
          parking: "Parking",
          gas_station: "Petrol pumps",
          electric_vehicle_charging_station: "EV charging",
          hospital: "Hospitals",
          police: "Police",
        }).map(([k, v]) => (
          <button
            key={k}
            className={"action " + (kind === k ? "sel" : "")}
            aria-pressed={kind === k}
            onClick={() => set(k)}
          >
            {React.createElement(serviceIcons[k], { size: 16 })}
            {v}
          </button>
        ))}
      </div>
      {error ? (
        <Blank>{error}</Blank>
      ) : items?.length ? (
        items.map((r, i) => (
          <div className="entry" key={i}>
            <span className="symbol">
              <PlaceIcon />
            </span>
            <div>
              <strong>{r.name}</strong>
              <p>
                {r.address}
                {r.source && " · " + r.source}
              </p>
              {r.url && (
                <a href={r.url} target="_blank" rel="noreferrer">
                  Google Maps ↗
                </a>
              )}
            </div>
            <Action
              onClick={() =>
                ctx.plan(
                  ctx.demo
                    ? r.point
                      ? r.name
                      : r.address
                    : r.name + ", " + r.address,
                )
              }
            >
              Directions
            </Action>
          </div>
        ))
      ) : (
        <Blank>{items ? "No matching places found." : "Searching…"}</Blank>
      )}
    </Card>
  );
}
function Assistant({ ctx }) {
  const [answer, set] = useState(""),
    [dest, edit] = useState(""),
    [loading, wait] = useState(false);
  const rows = ctx.city?.rows || [];
  async function ask(question) {
    const q = question.toLowerCase();
    if (!dest) {
      const match = rows.find((r) =>
        r.zone.split(" → ").some((v) => q.includes(v.toLowerCase())),
      );
      const r = match || [...rows].sort((a, b) => b.score - a.score)[0];
      return set(
        r
          ? (match ? "" : "Busiest monitored corridor · ") +
              r.zone +
              " takes " +
              r.min +
              " min. Congestion is " +
              r.score +
              "% now. " +
              (r.next == null
                ? "Forecast unavailable."
                : "The next-hour estimate is " + r.next + "%.")
          : "City data unavailable. Choose a destination to compare routes.",
      );
    }
    const from = ctx.demo
      ? ctx.places.find((p) => p !== dest)
      : ctx.gps?.value || ctx.input[0];
    if (!from)
      return set("Set a starting point in Route planner or enable GPS first.");
    wait(true);
    try {
      const v = await ctx.api("routes", { from, to: dest });
      const i = /fuel|eco|cost|petrol/.test(q)
        ? 2
        : /safe|risk/.test(q)
          ? 1
          : (v.suggested ?? 0);
      const r = v.options[i] || v.options[0],
        f = v.forecast?.[i];
      set(
        "From " +
          (ctx.gps ? "your location" : from) +
          " to " +
          dest +
          " · " +
          (["Fastest", "Safer", "Eco-friendly"][i] || "Suggested route") +
          " takes " +
          r.min +
          " min for " +
          r.km.toFixed(1) +
          " km, about " +
          money((r.km / ctx.prefs.mileage) * ctx.prefs.price) +
          ". " +
          (f
            ? "Congestion estimate " +
              f[0] +
              "% now, about " +
              Math.round((f[0] + f[1]) / 2) +
              "% in 30 minutes and " +
              f[1] +
              "% in one hour. Lowest of the next three hourly readings · " +
              bestTime(f)
            : "Forecast unavailable."),
      );
    } catch (e) {
      set(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="split">
      <Card title="Ask about your commute">
        <form className="entryForm" onSubmit={(e) => ask(form(e).question)}>
          <p>
            Choose a destination for a route comparison or ask about a monitored{" "}
            {cityName} corridor.
          </p>
          <PlaceField optional ctx={ctx} value={dest} change={edit} />
          <input
            aria-label="Traffic question"
            name="question"
            placeholder="How busy is Rajwada?"
          />
          <button disabled={loading} className="primary">
            <Sparkles /> {loading ? "Checking routes…" : "Ask assistant"}
          </button>
        </form>
        <div className="inline">
          {["Traffic now", "Fuel cost", "Safer route", "Leave later?"].map(
            (v) => (
              <Action key={v} disabled={loading} onClick={() => ask(v)}>
                {v}
              </Action>
            ),
          )}
        </div>
        {answer && (
          <div className="answer" role="status">
            {answer}
          </div>
        )}
        <p>
          {forecastNote}. Topic matching uses route estimates and the Python
          traffic forecast.
        </p>
      </Card>
      <Guidance rows={rows} go={ctx.go} />
    </div>
  );
}
function Submission({ ctx, kind }) {
  const report = kind === "incident",
    closure = kind === "closure";
  const [waiting, wait] = useState(false);
  const [draft, preview] = useState({});
  return (
    <Card
      title={
        report
          ? "Report a road issue"
          : closure
            ? "Publish a closure"
            : "Notify commuters"
      }
    >
      <form
        className="entryForm"
        onChange={
          report
            ? undefined
            : (e) => preview(Object.fromEntries(new FormData(e.currentTarget)))
        }
        onSubmit={async (e) => {
          const node = e.currentTarget,
            v = form(e);
          wait(true);
          const ok = await ctx.act(
            report ? "report" : "admin/publish",
            report ? v : { ...v, kind: v.kind || kind, hours: +v.hours },
            report
              ? "Report submitted for verification."
              : "Published to commuter notifications.",
          );
          if (ok) {
            node.reset();
            preview({});
          }
          wait(false);
        }}
      >
        {report ? (
          <label>
            Incident type
            <select name="category">
              {[
                "Accident",
                "Congestion",
                "Pothole",
                "Road closure",
                "Other",
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ) : (
          !closure && (
            <label>
              Notice type
              <select name="kind">
                <option value="announcement">Announcement</option>
                <option value="alert">Traffic alert</option>
              </select>
            </label>
          )
        )}
        <label>
          Area or road
          <input
            required
            name="area"
            maxLength={160}
            placeholder="Road name, landmark and city"
          />
        </label>
        <label>
          {closure ? "Reason and diversion" : "Details"}
          <textarea
            name="detail"
            required
            maxLength={350}
            rows="4"
            placeholder={
              closure
                ? "Which alternate road should commuters take?"
                : "Describe the situation without personal details."
            }
          />
        </label>
        {!report && (
          <label>
            Publish for
            <select name="hours">
              {[1, 3, 6, 12, 24, 72, 168].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? "hour" : "hours"}
                </option>
              ))}
            </select>
          </label>
        )}
        {!report && <Preview draft={draft} closure={closure} />}
        <button className="primary" disabled={waiting}>
          {report
            ? "Submit report"
            : closure
              ? "Publish closure"
              : "Publish notice"}
        </button>
      </form>
    </Card>
  );
}
function Analytics({ ctx }) {
  const [period, set] = useState("week");
  const url = "admin/history?period=" + period;
  const [result, , error] = useLoad(
    async () => ({ period, ...(await ctx.api(url)) }),
    [period, ctx.city?.time],
  );
  const data = result?.period === period ? result : null;
  const points = data?.series || [];
  return (
    <Card
      extra="opsTrends"
      title="Traffic trends"
      action={
        <div className="segments">
          {["day", "week", "month"].map((v, i) => (
            <button
              key={v}
              onClick={() => set(v)}
              className={v === period ? "sel" : ""}
            >
              {["24h", "7d", "30d"][i]}
            </button>
          ))}
        </div>
      }
    >
      <ReportSummary points={points} />
      <p>
        Average congestion · IST · {points.length} observed intervals. Only
        sampled periods are included.
      </p>
      {points.length ? (
        <div className="bars">
          {points.map((r) => {
            const tick = new Date(r.t).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
              ...(period === "day"
                ? { hour: "2-digit", hour12: false }
                : { day: "numeric", month: "short" }),
            });
            return (
              <div
                key={r.t}
                title={tick + " · " + r.score + "% · " + r.n + " samples"}
              >
                <small>{r.score}%</small>
                <div style={{ height: Math.max(2, r.score) + "%" }} />
                <small>{tick}</small>
              </div>
            );
          })}
        </div>
      ) : (
        <Blank>{error || "Waiting for sampled traffic."}</Blank>
      )}
      {data?.zones.map((z) => (
        <div className="entry" key={z.zone}>
          <div>
            <strong>{z.zone}</strong>
            <small>{z.n} observations</small>
          </div>
          <span className="zoneMeter">
            <i style={{ width: z.score + "%" }} />
          </span>
          <span>{z.minutes} min</span>
          <b className={colour(z.score)}>{z.score}%</b>
        </div>
      ))}
      <div className="inline">
        {["pdf", "xlsx"].map((fmt) => (
          <a
            key={fmt}
            className="action"
            href={"/api/" + url + "&format=" + fmt}
            download
          >
            <Download />
            {fmt === "pdf" ? "PDF report" : "Excel workbook"}
          </a>
        ))}
      </div>
    </Card>
  );
}

function Authority({ ctx }) {
  const { page, ops, city, go, act, approved, reviews } = ctx;
  const rows = city?.rows || [],
    events = ops?.events || [],
    reports = events.filter((e) => e.kind === "incident"),
    pending = reports.filter((e) => e.status === "Pending").sort(sortCases),
    calls = ops?.emergencies || [];
  const decide = (id, status) =>
    act("admin/decision", { id, status }, "Status updated.");
  const overview = page === "Overview";
  const incidents = (
    <Card
      title="Incident queue"
      action={
        overview && (
          <Action onClick={() => go("Incident management")}>
            Manage <ChevronRight />
          </Action>
        )
      }
    >
      <Feed
        items={overview ? pending.slice(0, 4) : reports}
        empty="No reports waiting for review."
        manage={decide}
      />
    </Card>
  );
  const hotspots = (
    <Card title="Accident hotspots">
      {ops?.hotspots?.length ? (
        ops.hotspots.map((h) => (
          <div className="entry" key={h.area}>
            <TriangleAlert />
            <div>{h.area}</div>
            <b className="red">{h.count}</b>
          </div>
        ))
      ) : (
        <Blank>No verified accidents in the last 30 days.</Blank>
      )}
      <small>
        Verified or resolved accident reports grouped by area · 30 days
      </small>
    </Card>
  );
  const insights = (
    <Card
      extra={overview ? "" : "insightRows"}
      title={overview ? "AI traffic insights" : "Next-hour forecast"}
      action={
        overview && (
          <Action onClick={() => go("AI traffic insights")}>
            All <ChevronRight />
          </Action>
        )
      }
    >
      <p>
        {forecastNote}. Next-hour estimates use a sample daily profile.
        Decisions are recorded for internal review.{" "}
        {!overview && "Changes are shown in percentage points (pp)."}
      </p>
      {(overview
        ? rows.slice(0, 3)
        : [...rows].sort((a, b) => (b.next ?? -1) - (a.next ?? -1))
      ).map((r) => (
        <div className="entry" key={r.zone}>
          <span className="symbol purple">
            <Sparkles />
          </span>
          <div>
            <strong>{r.zone}</strong>
            {r.usual != null && (
              <p className={r.unusual ? "red" : ""}>
                {r.unusual ? "Unusual congestion · " : ""}Historical average
                near this hour · {r.usual}%
              </p>
            )}
            <p>{r.suggestion}</p>
            {overview ? (
              <small>
                {r.score}% now → {r.next ?? "—"}% predicted
              </small>
            ) : (
              <Forecast row={r} />
            )}
            {approved && (
              <select
                className="review"
                aria-label={r.zone}
                disabled={r.next == null}
                value={
                  reviews?.find(
                    (x) => x.zone === r.zone && x.suggestion === r.suggestion,
                  )?.decision || ""
                }
                onChange={(e) =>
                  act(
                    "admin/review",
                    { zone: r.zone, decision: e.target.value },
                    "Review saved.",
                  )
                }
              >
                <option value="" disabled>
                  Pending
                </option>
                <option>Reviewed</option>
                <option>Escalated</option>
              </select>
            )}
          </div>
        </div>
      ))}
      {!rows.length && <Blank>{ctx.err || "Collecting corridor data…"}</Blank>}
    </Card>
  );
  const emergency = (
    <Card
      extra="emergencyCard"
      title="Shared emergency alerts"
      action={<span className="red">{calls.length} active</span>}
    >
      <p>
        Opt-in location snapshots expire after 30 minutes. Acknowledging records
        a review only.
      </p>
      {calls.length ? (
        calls.map((e) => (
          <div className="entry" key={e.id}>
            <Siren />
            <div>
              <strong>
                {e.status} · {nowText(e.created)}
              </strong>
              <p>
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={"https://maps.google.com/?q=" + e.lat + "," + e.lng}
                >
                  View GPS location ↗
                </a>
              </p>
              {e.status === "Active" && (
                <Action onClick={() => decide(e.id, "Acknowledged")}>
                  Acknowledge
                </Action>
              )}
            </div>
          </div>
        ))
      ) : (
        <Blank>
          {!overview && <ShieldCheck size={38} />}
          {ops ? "No shared SOS alerts." : "Waiting for emergency data…"}
        </Blank>
      )}
    </Card>
  );
  if (
    !approved &&
    ![
      "Overview",
      "Live traffic",
      "Congestion heatmap",
      "AI traffic insights",
    ].includes(page)
  )
    return <Blank>Administrator approval is required for this section.</Blank>;
  switch (page) {
    case "Overview":
      return (
        <>
          <div className="metrics">
            <Stat
              icon={Activity}
              label="Mean congestion"
              value={rows.length ? averages(rows) + "%" : "—"}
            />
            <Stat
              icon={TriangleAlert}
              label={approved ? "Pending incidents" : "Heavy corridors"}
              value={
                approved
                  ? ops
                    ? pending.length
                    : "—"
                  : rows.filter((r) => r.score >= 60).length
              }
              tone="amber"
            />
            {approved ? (
              <>
                <Stat
                  icon={Users}
                  label="Users · last 5 min"
                  value={ops?.online ?? "—"}
                  tone="purple"
                />
                <Stat
                  icon={Car}
                  label="Ongoing trips"
                  value={ops?.active ?? "—"}
                  tone="green"
                />
              </>
            ) : (
              <Stat icon={MapPin} label="Corridors" value={rows.length} />
            )}
          </div>
          {approved && <VehicleOverview ctx={ctx} />}
          <div className="split">
            <CityMap {...ctx} compact />
            <div className="stack">
              {approved ? emergency : insights}
              {approved && incidents}
            </div>
          </div>
          {approved && (
            <div className="split">
              {insights}
              <div className="stack">
                {hotspots}
                <Card title="Public notices">
                  <Feed
                    items={events
                      .filter(
                        (e) =>
                          e.status === "Published" && e.expires > Date.now(),
                      )
                      .slice(0, 4)}
                  />
                </Card>
              </div>
            </div>
          )}
        </>
      );
    case "Vehicle Detection":
      return (
        <React.Suspense fallback={<p>Loading vehicle detection…</p>}>
          <VehicleDetection />
        </React.Suspense>
      );
    case "Team inbox":
      return <TeamInbox ctx={ctx} />;
    case "Incident management":
      return (
        <IncidentDesk
          {...{ reports, ctx, decide, hotspots }}
          submission={<Submission ctx={ctx} kind="incident" />}
        />
      );
    case "Emergency alerts":
      return ops ? (
        <EmergencyPanel calls={calls}>{emergency}</EmergencyPanel>
      ) : (
        emergency
      );
    case "AI traffic insights":
      return insights;
    case "Analytics & reports":
      return (
        <>
          <Analytics ctx={ctx} />
          {hotspots}
        </>
      );
    case "Public announcements":
    case "Road closures": {
      const road = page === "Road closures";
      return (
        <div className={"split publishDesk " + (road ? "closures" : "notices")}>
          <Submission
            key={page}
            ctx={ctx}
            kind={road ? "closure" : "announcement"}
          />
          <Card
            title={road ? "Closure history" : "Announcement history"}
            action={
              <span className="green">
                {
                  events.filter(
                    (e) =>
                      e.kind !== "incident" &&
                      (e.kind === "closure") === road &&
                      e.status === "Published" &&
                      e.expires > Date.now(),
                  ).length
                }{" "}
                active
              </span>
            }
          >
            <Feed
              items={events
                .filter(
                  (e) =>
                    e.kind !== "incident" && (e.kind === "closure") === road,
                )
                .map((e) =>
                  e.status === "Published" && e.expires <= Date.now()
                    ? { ...e, status: "Expired" }
                    : e,
                )}
              manage={decide}
            />
          </Card>
        </div>
      );
    }
    default:
      return (
        <CityMap key={page} {...ctx} heat={page === "Congestion heatmap"} />
      );
  }
}
function Content({ ctx }) {
  const {
    page,
    prefs,
    desk,
    save,
    plan,
    user,
    authDemo,
    api,
    act,
    go,
    reminders,
  } = ctx;
  if (page === "Profile & settings")
    return (
      <div className="split">
        <Card title="Your account">
          {ctx.staffPortal ? (
            <div className="staffIdentity">
              <b>{ctx.name[0]}</b>
              <div>
                <strong>{ctx.name}</strong>
                {ctx.name !== user.name && <p>{user.name}</p>}
                <small>
                  <ShieldCheck size={14} />
                  {ctx.approved ? "Approved authority" : "Read-only authority"}
                </small>
              </div>
            </div>
          ) : (
            <p>{user.name}</p>
          )}
          <form
            className="entryForm"
            onSubmit={(e) => save({ display: form(e).display })}
          >
            <label>
              Display name
              <input name="display" maxLength={50} defaultValue={ctx.name} />
            </label>
            <button className="primary">Save profile</button>
          </form>
          <Action onClick={() => ctx.show("Account")}>
            Account menu <ChevronRight />
          </Action>
        </Card>
        <Card title="Appearance">
          <label className="entryForm">
            Navigation language · भाषा
            <select
              value={hi ? "hi" : "en"}
              onChange={(e) => {
                localStorage.setItem("flow-language", e.target.value);
                location.reload();
              }}
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
            </select>
          </label>
          <p>
            Menus, route planning and Google directions. Voice availability
            depends on your device.
          </p>
          <Action onClick={ctx.theme}>
            {ctx.dark ? <Sun /> : <Moon />}Switch to{" "}
            {ctx.dark ? "light" : "dark"} mode
          </Action>
          <p>Theme is saved on this device.</p>
        </Card>
      </div>
    );
  if (ctx.staffPortal) return <Authority ctx={ctx} />;
  switch (page) {
    case "Home":
      return <Home ctx={ctx} />;
    case "My trips":
      return (
        <>
          <TravelStats history={desk.history} />
          <Card title="Driving summary">
            <p>
              {desk.history.reduce((n, v) => n + (v.overs || 0), 0)} speed limit
              warnings across {desk.history.filter((v) => v.peak > 0).length}{" "}
              trips with recorded movement. Readings depend on GPS and available
              speed limits.
            </p>
          </Card>
          <Card title="Trip history">
            <Trips items={desk.history} plan={plan} />
            <p>
              Estimated distance, running cost and tailpipe CO₂. Most recent 100
              trips.
            </p>
          </Card>
        </>
      );
    case "Saved places":
    case "Scheduled trips":
      return (
        <Library key={page} ctx={ctx} schedule={page === "Scheduled trips"} />
      );
    case "Nearby services":
      return <Nearby ctx={ctx} />;
    case "My vehicle":
      return <Vehicle ctx={ctx} />;
    case "Live traffic":
      return <CityMap {...ctx} />;
    case "AI assistant":
      return <Assistant ctx={ctx} />;
    case "Report incident":
      return (
        <div className="split">
          <Submission ctx={ctx} kind="incident" />
          <Card title="Community reports">
            <Feed items={desk.feed.filter((r) => r.kind === "incident")} />
          </Card>
        </div>
      );
    case "Notifications":
      return (
        <Card
          title="Notices & reminders"
          action={
            <Action onClick={() => save({ read: true })}>Mark all read</Action>
          }
        >
          {reminders.map((v, i) => (
            <div className="entry" key={i}>
              <CalendarClock />
              <div>
                {v.name} · {nowText(v.at)}
                <p>{v.address}</p>
              </div>
              <Action onClick={() => plan(v.address)}>Start planning</Action>
            </div>
          ))}
          <Feed items={desk.feed} empty="No city notices right now." />
        </Card>
      );
    case "Safety centre":
      return (
        <div className="split">
          <Card title="Emergency contact">
            {authDemo ? (
              <p>Calls and messages are disabled in demo mode.</p>
            ) : (
              <Contact api={api} />
            )}
            <button className="sos" onClick={() => ctx.show("Emergency SOS")}>
              <ShieldPlus /> Emergency SOS
            </button>
          </Card>
          <Card title="Safety check-ins">
            <form
              className="entryForm"
              onSubmit={(e) => {
                const f = form(e);
                save({
                  timer: +f.timer,
                  stopMinutes: +f.stopMinutes,
                  medical: f.medical,
                });
              }}
            >
              {[
                ["timer", "Check in every", [0, 15, 30, 60, 120]],
                ["stopMinutes", "Check after a stop of", [0, 5, 10, 15, 30]],
              ].map(([key, label, values]) => (
                <label key={key}>
                  {label}
                  <select name={key} defaultValue={prefs[key]}>
                    {values.map((n) => (
                      <option key={n} value={n}>
                        {n ? n + " min" : "Off"}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <p>
                Prompts appear during open navigation only. Stop checks need GPS
                speed. Only tapping SOS requests calls and messages.
              </p>
              <label>
                Personal medical note (optional)
                <textarea
                  name="medical"
                  maxLength={180}
                  defaultValue={prefs.medical}
                  placeholder="Allergies or important information"
                />
              </label>
              <small>
                Stored in your server profile. Not sent to contacts or
                authorities.
              </small>
              <button className="primary">Save safety settings</button>
            </form>
          </Card>
          <Card title="Location privacy">
            <label className="inline">
              <input
                type="checkbox"
                checked={prefs.share}
                onChange={(e) => save({ share: e.target.checked })}
              />
              Share SOS location with approved traffic authorities
            </label>
            <p>
              When enabled, SOS shares a single GPS location for up to 30
              minutes. Turning this off removes the alert. This does not
              dispatch emergency services.
            </p>
            {desk.shared && (
              <Action
                onClick={() => act("safe", {}, "Location sharing stopped.")}
              >
                I'm safe · Stop sharing
              </Action>
            )}
          </Card>
        </div>
      );
    default:
      return null;
  }
}
const empty = {
  feed: [],
  history: [],
  prefs: {
    places: [],
    schedule: [],
    read: 0,
    vehicle: "Petrol",
    mileage: 14,
    price: 100,
    co2: 2.31,
  },
};
export function Frame({
  authDemo,
  invalidateRoutes,
  children,
  api,
  places,
  user,
  demo,
  staffPortal,
  show,
  gps,
  locationError,
  locate,
  input,
  plan,
  page,
  go,
  brand,
}) {
  const [dark, tint] = useState(
      () => localStorage.getItem("flow-theme") === "dark",
    ),
    [menu, open] = useState(false),
    [slot, shortcut] = useState(""),
    [toast, say] = useState("");
  const approved = !!user.authority;
  const [desk = empty, refreshDesk, deskError] = useLoad(
    () => api("desk"),
    [],
    30000,
  );
  const [city, refresh, err] = useLoad(() => api("city"), [], 300000);
  const [ops, refreshOps, opsError] = useLoad(
    () => (approved ? api("admin/operations") : null),
    [approved],
    15000,
  );
  const [reviewData, refreshReviews, reviewError] = useLoad(
    () => (approved ? api("admin") : null),
    [approved],
    300000,
  );
  const area = !demo && gps && inside(gps.point) ? gps.point : defaultCity;
  const [weather] = useLoad(
    () => (staffPortal ? null : api("local", { point: area, type: "weather" })),
    [gps],
    900000,
  );
  const [local, , localError] = useLoad(
    () =>
      staffPortal ? null : api("local", { point: area, type: "incidents" }),
    [gps],
    300000,
  );
  const { prefs } = desk;
  const display =
    prefs.display ||
    user.display ||
    user.name
      .split("@")[0]
      .replace(/[._0-9]+/g, " ")
      .trim() ||
    "Commuter";
  const name = display.charAt(0).toUpperCase() + display.slice(1);
  const reminders = prefs.schedule.filter(
    (v) => v.at >= Date.now() && v.at < Date.now() + 1800000,
  );
  const [focusId, focusCase] = useState("");
  const unseen = (ops?.alerts || []).filter((a) => a.following && !a.ack);
  const latest = useRef(0);
  useEffect(() => {
    if (!ops?.alerts) return;
    const arrivals = ops.alerts.filter(
      (a) => a.following && !a.ack && a.seq > latest.current,
    );
    if (arrivals.length)
      say(
        arrivals.length === 1
          ? "New assignment · " +
              arrivals[0].team +
              " · " +
              arrivals[0].category
          : arrivals.length + " assignments in Team inbox",
      );
    latest.current = Math.max(latest.current, ops.alerts[0]?.seq || 0);
  }, [ops]);
  const count = approved
    ? unseen.length +
      (ops?.emergencies.length || 0) +
      (ops?.events.filter((r) => r.status === "Pending").length || 0)
    : desk.feed.filter((r) => r.updated > prefs.read).length + reminders.length;
  function theme() {
    tint(!dark);
    localStorage.setItem("flow-theme", dark ? "light" : "dark");
  }
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => say(""), 4200);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    open(false);
    window.scrollTo(0, 0);
  }, [page]);
  async function act(path, body, success) {
    try {
      const result = await api(path, body);
      if (path === "preferences" && (body.vehicle || body.timer !== undefined))
        invalidateRoutes();
      const alert = result?.notification;
      say(
        alert
          ? "Team inbox updated · " +
              alert.members +
              " following · " +
              smsText(alert.sms)
          : success,
      );
      refreshDesk();
      if (approved) refreshOps();
      if (path === "admin/review") refreshReviews();
      return true;
    } catch (e) {
      say(e.message);
      return false;
    }
  }
  const save = (body) => act("preferences", body, "Saved.");
  const ctx = {
    focusId,
    openCase: (id) => {
      focusCase(id);
      go("Incident management");
    },
    clearFocus: () => focusCase(""),
    api,
    authDemo,
    demo,
    staffPortal,
    approved,
    user,
    places,
    page,
    go,
    show,
    plan,
    desk,
    city,
    err,
    refresh,
    ops,
    reviews: reviewData?.reviews,
    prefs,
    weather,
    local,
    localError,
    gps,
    locate,
    locError: locationError,
    input,
    name,
    save,
    act,
    slot,
    addPlace: (n) => {
      shortcut(n);
      go("Saved places");
    },
    theme,
    dark,
    reminders,
  };
  const nav = staffPortal
    ? approved
      ? [
          ...staff.slice(0, 10),
          ["Vehicle Detection", Video],
          ...staff.slice(10),
        ]
      : staff
    : customers;
  const groupStarts = staffPortal ? [0, 3, approved ? 11 : 10] : [0, 4, 9];
  return (
    <div
      data-section={staffPortal ? page : undefined}
      className={
        "flow" + (staffPortal ? " command" : "") + (dark ? " night" : "")
      }
    >
      {menu && (
        <button
          className="veil"
          aria-label="Close menu"
          onClick={() => open(false)}
        />
      )}
      <div className={"rail" + (menu ? " opened" : "")}>
        {brand}
        <small className="portalName">
          {cityName} · {staffPortal ? "Traffic authority" : "Commuter"}
        </small>
        <div className="railLinks">
          {nav.map(([v, Icon], i) => (
            <React.Fragment key={v}>
              {groupStarts.includes(i) && (
                <small>
                  {
                    (staffPortal
                      ? ["Monitor", "Operations", "Personal"]
                      : ["Explore", "My journeys", "Account"])[
                      groupStarts.indexOf(i)
                    ]
                  }
                </small>
              )}
              <button
                aria-current={v === page ? "page" : undefined}
                onClick={() => {
                  go(v);
                  open(false);
                  if (v === "Saved places") shortcut("");
                }}
              >
                <Icon />
                {tr(v)}
                {v === "Team inbox" && unseen.length > 0 && (
                  <b>{unseen.length}</b>
                )}
                {v === "Notifications" && count > 0 && <b>{count}</b>}
              </button>
            </React.Fragment>
          ))}
        </div>
        <button
          className="railUser"
          aria-label="Account"
          onClick={() => show("Account")}
        >
          <span>{name[0]}</span>
          <div>
            {name}
            <small>
              {staffPortal
                ? approved
                  ? "Authority"
                  : "Read-only"
                : "Customer"}
            </small>
          </div>
          <ChevronRight />
        </button>
      </div>
      <div className="surface">
        <div className="bar">
          <button
            className="burger"
            aria-label="Open menu"
            onClick={() => open(true)}
          >
            <Menu />
          </button>
          <div className="barTitle">
            {staffPortal && (
              <span className="opsCrumb">
                Authority <ChevronRight />
              </span>
            )}
            {tr(page)}
          </div>
          {staffPortal && <Jump pages={nav} go={go} />}
          <CityTime />
          {demo && (
            <button className="demoSwitch" onClick={() => show("Account")}>
              DEMO DATA
            </button>
          )}
          <button
            className="circleBtn"
            aria-label="Change theme"
            onClick={theme}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          <button
            className="circleBtn"
            aria-label="View alerts"
            onClick={() =>
              go(
                staffPortal
                  ? ops?.emergencies.length
                    ? "Emergency alerts"
                    : unseen.length
                      ? "Team inbox"
                      : "Incident management"
                  : "Notifications",
              )
            }
          >
            <Bell />
            {count > 0 && <i />}
          </button>
          <button className="sos" onClick={() => show("Emergency SOS")}>
            <ShieldPlus /> SOS
          </button>
          <button
            className="mobileUser"
            aria-label="Profile menu"
            onClick={() => show("Account")}
          >
            {name[0]}
          </button>
        </div>
        {page === "Route planner" ? (
          <>
            {desk.feed.some(
              (e) => e.kind === "closure" || e.kind === "alert",
            ) && (
              <button
                className="routeNotice"
                onClick={() =>
                  go(staffPortal ? "Road closures" : "Notifications")
                }
              >
                Road notices available · Review before travel{" "}
                <ChevronRight size={14} />
              </button>
            )}
            {children}
          </>
        ) : (
          <main className="canvas">
            {staffPortal && demo && (
              <small className="sampleMobile">
                DEMO DATA · Simulated city data
              </small>
            )}
            {staffPortal && !approved && (
              <div className="warning">
                Read-only dashboard. Official actions require administrator
                approval.
              </div>
            )}
            {demo && !staffPortal && (
              <small className="demoInfo">
                DEMO DATA · Simulated traffic and trips
              </small>
            )}
            {(deskError || opsError || reviewError) && (
              <div className="warning">
                {deskError || opsError || reviewError}{" "}
                <Action
                  onClick={() => {
                    refreshDesk();
                    refreshOps();
                    refreshReviews();
                  }}
                >
                  Retry
                </Action>
              </div>
            )}
            {staffPortal && page === "Overview" && (
              <div className="opsHero">
                <div>
                  <small>
                    <MapPin size={14} /> {cityName.toUpperCase()} · CITY
                    OPERATIONS
                  </small>
                  <h1>{tr("Traffic overview")}</h1>
                  <p>
                    {city?.time
                      ? (demo ? "Sample data" : "City snapshot") +
                        " · " +
                        city.rows.length +
                        " corridors · " +
                        new Date(city.time).toLocaleTimeString("en-IN", {
                          hour: "numeric",
                          minute: "2-digit",
                          timeZone: "Asia/Kolkata",
                        }) +
                        " IST"
                      : err
                        ? "Traffic data unavailable"
                        : "Loading city traffic…"}
                  </p>
                  <div className="opsLinks">
                    <button onClick={() => go("Live traffic")}>
                      <MapIcon size={16} />
                      Live traffic
                    </button>
                    {approved && (
                      <button onClick={() => go("Incident management")}>
                        <TriangleAlert size={16} />
                        Manage incidents
                      </button>
                    )}
                  </div>
                </div>
                <Action
                  onClick={() => {
                    refresh();
                    refreshOps();
                    refreshReviews();
                  }}
                >
                  <RefreshCw />
                  Refresh
                </Action>
              </div>
            )}
            {staffPortal &&
              !["Overview", "Incident management", "Team inbox"].includes(
                page,
              ) && (
                <div className="opsPageHeading">
                  <div>
                    <small>
                      <MapPin size={14} /> {cityName} ·{" "}
                      {demo ? "Simulation" : "Traffic authority"}
                    </small>
                    <h1>{tr(page)}</h1>
                  </div>
                  {[
                    "Live traffic",
                    "Congestion heatmap",
                    "AI traffic insights",
                  ].includes(page) &&
                    city?.time && (
                      <span className="sampleStamp">
                        <Clock3 size={15} />
                        Sampled {nowText(city.time)}
                      </span>
                    )}
                </div>
              )}
            <Content ctx={ctx} />
          </main>
        )}
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}
