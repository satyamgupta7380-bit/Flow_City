import { cityName, forecastNote } from "./location.mjs";
import { defaultPair } from "./locations.mjs";
import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Route,
  LayoutDashboard,
  Bell,
  ShieldPlus,
  ChevronDown,
  ArrowUpDown,
  MapPin,
  LocateFixed,
  Zap,
  Leaf,
  ShieldCheck,
  Fuel,
  Navigation,
  Clock3,
  RotateCw,
  TriangleAlert,
  X,
  ChevronRight,
  Download,
  Hospital,
  Share2,
  Search,
  Car,
  Milestone,
} from "lucide-react";
import MapView from "./Map.jsx";
import { Contact, Address } from "./PlannerTools.jsx";
import Trip from "./Trip.jsx";
import Auth from "./Auth.jsx";
import "@fontsource-variable/manrope";
import "./style.css";
import { Frame } from "./Dashboard.jsx";
import "./city.css";
import "./authority.css";

import { hi, tr } from "./language.mjs";
const titles = [
    "Fastest",
    "Safer",
    "Eco-friendly",
    "Alternate 1",
    "Alternate 2",
  ],
  icons = [Zap, ShieldCheck, Leaf, Route, Route];
const time = (min) =>
  new Date(Date.now() + 60000 * min).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
async function api(path, body) {
  const r = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const result = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && path !== "login") location.reload();
    throw Error(result.error || "Request unavailable. Try again later.");
  }
  return result;
}
function Modal({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <div className="row">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
function Brand() {
  return (
    <div className="brand">
      <b>
        <Navigation fill="white" size={23} />
      </b>
      Flow<span>City</span>
    </div>
  );
}
function App() {
  const [link, clearLink] = useState(() => {
    const hash = new URLSearchParams(location.hash.slice(1));
    if (
      !hash.has("access_token") &&
      !hash.has("error_description") &&
      !hash.has("error")
    )
      return null;
    history.replaceState(null, "", location.pathname);
    return Object.fromEntries(hash);
  });
  const [pending, setPending] = useState(false);
  const [status, set] = useState(),
    [error, err] = useState("");
  async function login(body, action = "login") {
    if (pending) return;
    setPending(true);
    err("");
    try {
      const user = await api(action, body);
      clearLink(null);
      set((s) => ({ ...s, user }));
      err("");
    } catch (e) {
      err(e.message);
    } finally {
      setPending(false);
    }
  }
  useEffect(() => {
    api("status")
      .then((s) => {
        set(s);
        if (s.demo && !s.user) login({ role: "commuter" });
      })
      .catch((e) => err(e.message));
  }, []);
  if (status && !status.demo && (!status.user || link))
    return (
      <Auth
        link={link}
        api={api}
        onLogin={login}
        pending={pending}
        error={error}
        clear={() => err("")}
        brand={<Brand />}
      />
    );
  if (!status?.user)
    return (
      <main className="login">
        <section>
          <Brand />
          <p>{error || "Loading your workspace…"}</p>
        </section>
      </main>
    );
  return <Workspace key={status.user.name} {...status} login={login} />;
}
function Workspace({
  demo: authDemo,
  sampleTraffic,
  statusProvider,
  user,
  places,
  login,
}) {
  const demo = sampleTraffic ?? authDemo;
  const [tolls, setTolls] = useState({});
  const [trip, plan] = useState(demo ? defaultPair : ["", ""]);
  const [input, edit] = useState(trip),
    [data, set] = useState(),
    [id, select] = useState(0),
    [modal, show] = useState(""),
    [busy, wait] = useState(false),
    [error, err] = useState(""),
    [notice, note] = useState(""),
    [active, start] = useState(false),
    [page, go] = useState(
      user.authority || user.role === "authority" ? "Overview" : "Home",
    );
  const staffPortal = user.authority || user.role === "authority";
  const admin = page !== "Route planner";
  const riding = useRef(null);
  function begin() {
    if (busy || !r) return;
    riding.current = api("ride", {
      action: "start",
      from: trip[0] === gps?.value ? "Current location" : trip[0],
      to: trip[1],
    }).catch(() => null);
    start(true);
  }
  async function finish(result) {
    const ride = await riding.current;
    if (ride)
      try {
        await api("ride", {
          action: "finish",
          id: ride.id,
          toll: +toll,
          ...result,
        });
      } catch {
        err("Could not save trip history.");
      }
    else err("Trip tracking was unavailable.");
    start(false);
  }
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(async () => {
      const ride = await riding.current;
      if (ride) api("ride", { action: "pulse", id: ride.id }).catch(() => {});
    }, 45000);
    return () => clearInterval(timer);
  }, [active]);
  const [gps, setGps] = useState(null),
    [finding, searching] = useState(false),
    [locationError, locationMessage] = useState("");
  const request = useRef(0);
  function useMyLocation() {
    const n = ++request.current;
    searching(true);
    locationMessage("");
    function failed() {
      if (n !== request.current) return;
      searching(false);
      locationMessage(
        "Location unavailable. Allow location or enter a starting point.",
      );
    }
    if (!navigator.geolocation) return failed();
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (n !== request.current) return;
        const point = [coords.latitude, coords.longitude];
        const value = point.join(",");
        setGps({ point, value, accuracy: Math.round(coords.accuracy) });
        edit((pair) => [value, pair[1]]);
        searching(false);
      },
      failed,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 },
    );
  }
  function manual() {
    request.current++;
    searching(false);
    locationMessage("");
  }
  const phase = useRef(0),
    lock = useRef(false);
  async function load(pair, refresh = false) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    err("");
    try {
      const next = await api("routes", {
        from: pair[0],
        position: gps && pair[0] === gps.value ? gps.point : undefined,
        to: pair[1],
        language: hi ? "hi" : "en",
        phase: phase.current,
      });
      if (
        refresh &&
        data &&
        JSON.stringify(data.options[0].pts) !==
          JSON.stringify(next.options[0].pts)
      )
        note("Traffic changed. A new fastest route is available.");
      else if (!refresh) {
        plan(pair);
        select(next.preference ?? 0);
        setTolls({});
        note("");
        start(false);
      }
      select((i) => (next.options[i] ? i : 0));
      set(next);
    } catch (e) {
      err(e.message);
    } finally {
      wait(false);
      lock.current = false;
    }
  }
  useEffect(() => {
    if (staffPortal && admin) return;
    if (demo) {
      if (!admin && !data) load(trip);
    } else if (!input[0]) useMyLocation();
    return () => {
      request.current++;
    };
  }, [staffPortal && admin]);
  useEffect(() => {
    if (demo && !admin && !data) load(input);
  }, [page]);
  useEffect(() => {
    if (admin || active || !data || input.some((v, i) => v !== trip[i])) return;
    const t = setInterval(() => {
      if (!document.hidden) {
        phase.current = 1 - phase.current;
        load(trip, true);
      }
    }, 120000);
    return () => clearInterval(t);
  }, [trip, data, admin, active, input]);
  const r = data?.options[id],
    changed = input.some((x, i) => x !== trip[i]);
  const toll = tolls[id] ?? r?.toll ?? "";
  const setToll = (value) => setTolls((prev) => ({ ...prev, [id]: value }));
  function destination(to) {
    const source = demo
      ? input[0] === to
        ? places.find((v) => v !== to)
        : input[0]
      : gps?.value || input[0];
    const pair = [source, to];
    edit(pair);
    go("Route planner");
    if (source && to && source !== to) load(pair);
  }
  const close = () => show("");
  return (
    <>
      {active ? (
        <Trip
          {...{ trip, api, demo, id, data }}
          end={finish}
          sos={() => show("Emergency SOS")}
          alerts={() => show("Traffic alerts")}
        />
      ) : (
        <Frame
          {...{
            authDemo,
            user,
            demo,
            places,
            staffPortal,
            page,
            go,
            api,
            show,
            input,
            gps,
            locationError,
          }}
          locate={useMyLocation}
          plan={destination}
          invalidateRoutes={() => set(undefined)}
          brand={<Brand />}
        >
          <main className="planner">
            <aside>
              {staffPortal && (
                <small className="planKicker">
                  <Route size={15} /> Field navigation
                </small>
              )}
              <small className="modelNote">
                {demo ? "DEMO DATA · " : ""}
                {forecastNote}
              </small>
              <div className="row plannerHead">
                <h1>{tr("Plan your trip")}</h1>
                <span className="drive">
                  <Car size={16} /> Driving
                </span>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  load(input);
                }}
              >
                <div className="fields">
                  {input.map((v, i) => (
                    <label key={i}>
                      {i ? (
                        <MapPin color="#ee5158" size={21} />
                      ) : (
                        <span className="origin" />
                      )}
                      <div>
                        <small>
                          {tr(i ? "Destination" : "Starting point")}
                        </small>
                        {demo ? (
                          <select
                            aria-label={i ? "Destination" : "Starting point"}
                            value={v}
                            onChange={(e) =>
                              edit(
                                input.map((k, j) =>
                                  j === i ? e.target.value : k,
                                ),
                              )
                            }
                          >
                            {places.map((p) => (
                              <option key={p}>{p}</option>
                            ))}
                          </select>
                        ) : (
                          <Address
                            api={api}
                            label={i ? "Destination" : "Starting point"}
                            near={gps?.point}
                            placeholder={
                              i
                                ? "Where to?"
                                : finding
                                  ? "Locating you…"
                                  : "Enter starting point"
                            }
                            value={v === gps?.value ? "Current location" : v}
                            change={(text) => {
                              if (!i) manual();
                              edit((prev) =>
                                prev.map((k, j) => (j === i ? text : k)),
                              );
                            }}
                          />
                        )}
                      </div>
                    </label>
                  ))}
                  <button
                    type="button"
                    className="swap"
                    aria-label="Swap locations"
                    disabled={finding}
                    onClick={() => {
                      manual();
                      edit([...input].reverse());
                    }}
                  >
                    <ArrowUpDown size={18} />
                  </button>
                </div>
                {!demo && (
                  <>
                    <div className="locationRow">
                      <button
                        type="button"
                        disabled={finding || busy}
                        onClick={useMyLocation}
                      >
                        <LocateFixed size={16} />
                        {finding
                          ? "Locating…"
                          : input[0] === gps?.value
                            ? "Refresh location"
                            : "Use current location"}
                      </button>
                      {input[0] === gps?.value && (
                        <small>±{gps.accuracy} m</small>
                      )}
                    </div>
                    {locationError && <p role="status">{locationError}</p>}
                  </>
                )}
                {(changed || !data) && (
                  <button
                    className="primary"
                    disabled={busy || finding || !input.every((x) => x.trim())}
                  >
                    <Search /> {busy ? "Finding routes…" : tr("Find routes")}
                  </button>
                )}
              </form>
              {error && <p role="alert">{error}</p>}
              {notice && (
                <button
                  className="notice"
                  onClick={() => {
                    select(0);
                    note("");
                  }}
                >
                  {notice} View
                </button>
              )}
              {r && !changed && (
                <>
                  <div className="row section">
                    <h3>{tr("Route options")}</h3>
                    <button
                      className="muted"
                      disabled={busy}
                      onClick={() => {
                        phase.current = 1 - phase.current;
                        load(trip, true);
                      }}
                    >
                      <RotateCw size={14} />
                      {busy ? "Updating" : "Refresh"}
                    </button>
                  </div>
                  {!demo && (
                    <div className="source">
                      Live · {r.provider}{" "}
                      {r.provider === "TomTom" && " · Google unavailable"}
                    </div>
                  )}
                  <div className="options">
                    {data.options.map((o, i) => {
                      let Icon = icons[i];
                      return (
                        <button
                          key={i}
                          className={
                            "option color" + i + (id === i ? " selected" : "")
                          }
                          onClick={() => select(i)}
                        >
                          <span className="icon">
                            <Icon size={21} />
                          </span>
                          <div>
                            <strong>{tr(titles[i])}</strong>
                            <span className="road" title={o.name}>
                              {o.name}
                            </span>
                          </div>
                          <div className="minutes">
                            {o.min} <small>min</small>
                          </div>
                          <div className="details">
                            <span>
                              <Milestone />
                              {o.km.toFixed(1)} km
                            </span>
                            <span>
                              <Fuel />
                              {o.fuel.toFixed(2)} {o.unit || "L"}
                            </span>
                            <span>
                              <Clock3 />
                              {time(o.min)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {r.cost != null && (
                    <div className="tripCost">
                      <label>
                        Expected toll ₹{" "}
                        <input
                          type="number"
                          min="0"
                          max="100000"
                          placeholder="—"
                          value={toll}
                          onChange={(e) =>
                            setToll(
                              e.target.value === ""
                                ? ""
                                : Math.max(
                                    0,
                                    Math.min(
                                      100000,
                                      Math.round(+e.target.value),
                                    ),
                                  ),
                            )
                          }
                        />
                      </label>
                      <b>
                        ₹{Math.round(r.cost + +toll)}{" "}
                        {toll === "" ? "before toll" : "total"}
                      </b>
                      <small>
                        {tolls[id] != null
                          ? "Manual toll"
                          : r.toll != null
                            ? "Google toll estimate"
                            : "Toll unavailable"}{" "}
                        · ₹{Math.round(r.cost)} energy · {r.carbon.toFixed(2)}{" "}
                        kg CO₂ · Driving routes
                      </small>
                    </div>
                  )}
                  <button
                    className="explain"
                    onClick={() => show("Route estimates")}
                  >
                    How are routes ranked? <ChevronRight size={15} />
                  </button>
                  <div className="bottom">
                    <button
                      disabled={changed || busy}
                      className="primary"
                      onClick={begin}
                    >
                      <Navigation fill="white" size={19} />
                      {tr("Start trip")}
                    </button>
                  </div>
                </>
              )}
            </aside>
            {!demo && (!r || changed) ? (
              <MapView
                key="location"
                id={0}
                api={api}
                home
                data={{
                  options: [{ pts: [], provider: statusProvider || "Google" }],
                }}
                navigation={
                  gps && input.includes(gps.value)
                    ? { point: gps.point }
                    : undefined
                }
              />
            ) : (
              <MapView
                key={JSON.stringify(trip)}
                {...{ demo, data, id, select, trip, api }}
                alerts={() => show("Traffic alerts")}
                forecast={() => show("AI traffic forecast")}
              />
            )}
          </main>
        </Frame>
      )}
      {modal && (
        <Modal title={modal} close={close}>
          {["Account", "Traffic authority"].includes(modal) && (
            <>
              <h3>{user.name}</h3>
              {!authDemo && <Contact api={api} />}
              <p>
                {staffPortal ? "Traffic authority" : "Customer"} ·{" "}
                {demo ? "DEMO DATA · " + cityName : r?.provider || "Live"}
              </p>
              {authDemo ? (
                <button
                  className="primary"
                  onClick={() =>
                    login({ role: user.authority ? "commuter" : "authority" })
                  }
                >
                  Switch to {user.authority ? "commuter" : "authority"} demo
                </button>
              ) : (
                <>
                  <p>
                    Only accounts granted authority access can review city
                    traffic.
                  </p>
                  <button
                    className="primary"
                    onClick={async () => {
                      await api("logout", {});
                      location.hash = staffPortal
                        ? "/authority/login"
                        : "/customer/login";
                      location.reload();
                    }}
                  >
                    Sign out
                  </button>
                </>
              )}
            </>
          )}
          {modal === "Traffic alerts" && (
            <Alerts data={changed ? null : data} demo={demo} />
          )}
          {modal === "Emergency SOS" && <SOS demo={authDemo} />}
          {modal === "Route estimates" && (
            <>
              <p>
                Fastest uses traffic-adjusted travel time. Safer favours less
                delay and fewer nearby reported incidents. It cannot guarantee
                road safety.
              </p>
              <p>
                Eco-friendly minimises energy use based on distance and your
                saved mileage. Check the toll estimate and edit it if needed.
                Actual consumption varies. Categories can recommend the same
                road.
              </p>
              <p>
                {demo
                  ? "The map, routes and alerts are illustrative. Refresh simulates traffic changes."
                  : "Routes refresh every two minutes while visible. Google provides traffic intervals when available. TomTom fallback shows reported delays and jams. Blue indicates the selected path."}
              </p>
            </>
          )}
          {modal === "AI traffic forecast" && (
            <>
              <p>{titles[id]} route · Estimated congestion (IST)</p>
              {data?.forecast?.[id] && (
                <p>
                  Lowest congestion in the next 2 hours ·{" "}
                  {bestTime(data.forecast[id])}. Hourly outlook for the next 24
                  hours.
                </p>
              )}
              {data?.forecast?.[id]?.map((n, i) => (
                <div className="metric" key={i}>
                  <span>
                    {i
                      ? String((data.hour + i) % 24).padStart(2, "0") +
                        ":" +
                        String(data.minute ?? 0).padStart(2, "0")
                      : "Now"}
                  </span>
                  <meter min="0" max="100" value={n} />
                  <b>{n}%</b>
                </div>
              )) || <p>Forecast unavailable. Check Python.</p>}
              <p>
                {forecastNote}. Experimental forecast using a sample daily
                profile and current delay. Congestion is the share of trip time
                lost to traffic.
              </p>
              {data?.suggested != null && (
                <>
                  <p>
                    Based on current travel time and predicted changes over the
                    next hour
                  </p>
                  <button
                    className="primary"
                    onClick={() => {
                      select(data.suggested);
                      close();
                    }}
                  >
                    Use AI pick · {titles[data.suggested]}
                  </button>
                </>
              )}
            </>
          )}
        </Modal>
      )}
    </>
  );
}
function Alerts({ data, demo }) {
  if (!data) return <p>Find a route to see nearby traffic alerts.</p>;
  const items = data.alerts;
  return (
    <>
      <p>
        {demo
          ? "Simulated incidents"
          : items
            ? "TomTom · Near the suggested routes"
            : "Incident feed unavailable"}
      </p>
      {items?.length === 0 && <p>No incidents reported.</p>}
      {items?.map((a, i) => (
        <div className="item" key={i}>
          <TriangleAlert size={20} color="#e08022" />
          <div>
            <strong>{a.name}</strong>
            <p>{a.detail}</p>
          </div>
        </div>
      ))}
    </>
  );
}
function SOS({ demo }) {
  const [calls, updateCalls] = useState([]),
    [texts, updateTexts] = useState([]);
  const [dispatch, report] = useState(null);
  const [phone, number] = useState("");
  const [call, setCall] = useState(demo ? "demo" : "pending");
  const callStates = {
    demo: "Demo · No call placed.",
    pending: "Requesting a voice call…",
    requested: "Call requested. Answer not confirmed.",
    missing: "No call placed. Save an emergency contact in Account.",
    disabled: "Voice calling is not configured.",
    cooldown: "Call already requested within the last minute.",
    unverified: "Call blocked. Verify the contact in Twilio.",
    failed: "Call failed. Call your contact directly.",
    unknown: "Call status unknown. Call your contact directly.",
  };
  useEffect(() => {
    if (demo) return;
    api("sos/call", {})
      .then((v) => {
        if (v.phone) number(v.phone);
        updateCalls(v.results || []);
        setCall(v.status);
      })
      .catch(() => setCall("unknown"));
  }, []);
  const states = {
    missing: "No saved number. Add one in Account.",
    disabled: "Automatic SMS is not configured. Use Messages below.",
    cooldown: "Recent SOS request. No repeat SMS within 60 seconds.",
    unverified: "SMS blocked. Verify the contact in Twilio.",
    failed: "SMS failed. Share manually now.",
    unknown: "SMS status unknown. Check with your contact.",
    queued: "SMS queued. Delivery not confirmed.",
    accepted: "SMS accepted. Delivery not confirmed.",
    sending: "SMS sending. Delivery not confirmed.",
    sent: "SMS sent. Delivery not confirmed.",
    delivered: "SMS delivery confirmed.",
    pending: "Requesting SOS SMS…",
  };

  const [point, set] = useState(null),
    [attempt, retry] = useState(0),
    [failed, fail] = useState(false);
  const [msg, say] = useState(""),
    [list, save] = useState(null);
  const link =
    point && "https://maps.google.com/?q=" + point.lat + "," + point.lng;
  const message =
    "SOS! I need help. Please contact me immediately." +
    (link ? " My location (approx. ±" + point.accuracy + " m) " + link : "");
  useEffect(() => {
    let active = true;
    fail(false);
    say("");
    if (!navigator.geolocation) {
      fail(true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!active) return;
        const p = { lat: coords.latitude, lng: coords.longitude };
        set({ ...p, accuracy: Math.round(coords.accuracy) });
        if (!demo) {
          report("pending");
          api("sos", p)
            .then((v) => {
              if (active) {
                number(v.phone || "");
                updateTexts(v.results || []);
                report(v.status);
              }
            })
            .catch(() => {
              if (active) report("unknown");
            });
        }
        if (!demo)
          api("gps", { ...p, type: "hospital" })
            .then((v) => {
              if (active) save(v.list || []);
            })
            .catch(() => {
              if (active) save([]);
            });
      },
      () => {
        if (active) fail(true);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
    );
    return () => {
      active = false;
    };
  }, [attempt]);
  async function share() {
    try {
      if (navigator.share) await navigator.share({ text: message });
      else {
        await navigator.clipboard.writeText(message);
        say("Copied. Paste and send the SOS to a trusted contact.");
      }
    } catch (e) {
      if (e.name !== "AbortError")
        say("Select the SOS text above to copy it manually.");
    }
  }
  return (
    <>
      <div className="sosDraft">
        <div role="status">
          {callStates[call]}
          {calls.slice(1).map((s, i) => (
            <p key={i}>
              Contact {i + 2} · {callStates[s]}
            </p>
          ))}
        </div>
        <strong role="status">
          {dispatch ? states[dispatch] : "SMS not sent"}
          {texts.slice(1).map((s, i) => (
            <p key={i}>
              Contact {i + 2} · {states[s]}
            </p>
          ))}
        </strong>
        {phone && <div>Emergency contact · {phone}</div>}
        <p>{message}</p>
        {!point && (
          <div role="status">
            {failed
              ? "Location unavailable. You can still share the message."
              : "Adding your location…"}
          </div>
        )}
      </div>
      <button className="primary sendSos" onClick={share}>
        <Share2 />
        {navigator.share ? "Share SOS" : "Copy SOS"}
      </button>
      <div className="locationRow">
        {phone && <a href={"tel:" + phone}>Call directly</a>}
        <a href={"sms:" + phone + "?body=" + encodeURIComponent(message)}>
          Open in Messages
        </a>
        {failed && (
          <button onClick={() => retry((n) => n + 1)}>Retry GPS</button>
        )}
        {point && (
          <a href={link} target="_blank" rel="noreferrer">
            View location
          </a>
        )}
      </div>
      {msg && <p role="status">{msg}</p>}
      <p>
        This does not contact emergency services. Call local emergency services
        directly for immediate help.
      </p>
      {point && (
        <>
          {!demo && (
            <h3>
              {list === null
                ? "Finding nearby hospitals…"
                : list.length
                  ? "Nearby hospitals"
                  : "No hospital results available"}
            </h3>
          )}
          <a
            href={
              "https://www.google.com/maps/search/hospitals/@" +
              point.lat +
              "," +
              point.lng +
              ",14z"
            }
            target="_blank"
            rel="noreferrer"
          >
            Find hospitals on Google Maps ↗
          </a>
          {list?.map((h, i) => (
            <div className="item" key={i}>
              <Hospital />
              <div>
                <a href={h.url}>{h.name}</a>
                <p>{h.address}</p>
              </div>
            </div>
          ))}
        </>
      )}
    </>
  );
}
import { Watch } from "./RideSafety.jsx";
import { bestTime } from "./outlook.mjs";
if ("serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js").catch(() => {});
createRoot(document.getElementById("root")).render(
  location.hash.startsWith("#watch/") ? <Watch api={api} /> : <App />,
);
