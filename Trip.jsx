import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  ArrowUp,
  CornerUpRight,
  CornerUpLeft,
  Flag,
  Route,
  LocateFixed,
  Volume2,
  VolumeX,
  List,
  X,
  ShieldPlus,
} from "lucide-react";
import { RideSafety } from "./RideSafety.jsx";
import { hi, tr } from "./language.mjs";
import MapView from "./Map.jsx";
import { distance, track } from "./navigation.mjs";
import "./trip.css";

const format = (m) =>
  m >= 1000 ? (m / 1000).toFixed(1) + " km" : Math.round(m) + " m";
export default function Trip({ data, id, trip, demo, api, end, sos, alerts }) {
  const stats = useRef({ overs: 0, peak: null });
  const [route, replace] = useState(data.options[id]);
  const path = useMemo(() => track(route.pts, demo), [route, demo]);
  const [fix, locate] = useState(null),
    [problem, warn] = useState(""),
    [attempt, retry] = useState(0);
  const [limit, setLimit] = useState(null),
    [center, focus] = useState(null),
    [overview, toggle] = useState(false);
  const [voice, speak] = useState(
      () => !!window.speechSynthesis && !!window.SpeechSynthesisUtterance,
    ),
    [list, expand] = useState(false),
    [fraction, advance] = useState(0);
  const [routing, status] = useState(""),
    [arrived, finish] = useState(false);
  const completed = useRef(0);
  const lastRoute = useRef(0),
    routingNow = useRef(false),
    alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  useEffect(() => {
    if (arrived) return;
    if (demo) {
      const begin = Date.now();
      const timer = setInterval(() => {
        const f = Math.min(1, (Date.now() - begin) / 60000);
        advance(f);
        if (f === 1) finish(true);
      }, 250);
      return () => clearInterval(timer);
    }
    if (!navigator.geolocation) {
      warn("Location unavailable. Use HTTPS or localhost.");
      return;
    }
    let valid = true,
      last = 0,
      timeout;
    function lost(message) {
      if (!valid) return;
      warn(message);
      locate(null);
      setLimit(null);
      last = 0;
    }
    const watch = navigator.geolocation.watchPosition(
      ({ coords: c }) => {
        if (!valid) return;
        clearTimeout(timeout);
        if (c.accuracy > 80) {
          lost("Waiting for a more precise location");
          return;
        }
        timeout = setTimeout(() => lost("GPS signal lost"), 30000);
        const point = [c.latitude, c.longitude];
        warn("");
        locate({
          point,
          heading: c.heading,
          speed: c.speed == null ? null : Math.round(c.speed * 3.6),
        });
        focus((old) => (!old || distance(old, point) > 160 ? point : old));
        if (Date.now() - last > 15000) {
          const stamp = (last = Date.now());
          setLimit(null);
          api("gps", { lat: point[0], lng: point[1], type: "speed" })
            .then((v) => {
              if (valid && last === stamp) setLimit(v.limit);
            })
            .catch(() => {});
        }
      },
      (e) =>
        lost(
          e.code === 1
            ? "Allow location in browser settings"
            : "Waiting for GPS",
        ),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 3000 },
    );
    return () => {
      valid = false;
      clearTimeout(timeout);
      navigator.geolocation.clearWatch(watch);
    };
  }, [attempt, arrived]);
  useEffect(() => {
    if (!fix || arrived || routingNow.current) return;
    const { point } = fix;
    const { gap, f } = path.nearest(point);
    if (gap <= 85) {
      status("");
      advance(f);
      if (distance(point, route.pts.at(-1)) < 35 && f > 0.9) finish(true);
      return;
    }
    if (Date.now() - lastRoute.current < 30000) {
      status("Off route · waiting to retry");
      return;
    }
    status("Rerouting from your location…");
    routingNow.current = true;
    lastRoute.current = Date.now();
    api("routes", {
      from: trip[0],
      to: trip[1],
      position: point,
      language: hi ? "hi" : "en",
    })
      .then((next) => {
        if (!alive.current) return;
        const preferred = next.options[id < 3 ? id : 0] || next.options[0];
        if (!preferred?.pts?.length) throw Error();
        completed.current += route.km * fraction;
        replace(preferred);
        advance(0);
        status("");
      })
      .catch(() => {
        if (alive.current) status("Off route · rerouting unavailable");
      })
      .finally(() => {
        routingNow.current = false;
      });
  }, [fix, path, arrived]);
  const [alternative, offer] = useState(null);
  const current = useRef();
  useEffect(() => {
    current.current = { fix, minutes };
  }, [fix, fraction, route, arrived]);
  useEffect(() => {
    if (demo || arrived) return;
    let valid = true,
      expire;
    const timer = setInterval(async () => {
      const point = current.current?.fix?.point;
      if (
        !point ||
        document.hidden ||
        routingNow.current ||
        current.current.minutes < 4
      )
        return;
      try {
        const fresh = await api("routes", {
          from: trip[0],
          to: trip[1],
          position: point,
          language: hi ? "hi" : "en",
        });
        if (!valid || routingNow.current || !current.current.fix) return;
        const fastest = fresh.options[0],
          gain = current.current.minutes - fastest.min;
        if (gain < 3) return;
        const candidate = track(fastest.pts);
        if (
          ![0.1, 0.25, 0.5, 0.75, 0.9].some(
            (f) => path.nearest(candidate.at(f)).gap > 100,
          )
        )
          return;
        offer({ fastest, gain, candidate });
        expire = setTimeout(() => offer(null), 40000);
      } catch {
        /* Continue following the existing route during a provider outage. */
      }
    }, 120000);
    return () => {
      valid = false;
      clearInterval(timer);
      clearTimeout(expire);
      offer(null);
    };
  }, [route, arrived]);
  const hindi = hi && route.provider !== "TomTom";
  const progress = arrived ? 1 : fraction;
  const metres = route.km * 1000,
    remaining = metres * (1 - progress);
  const minutes = arrived
    ? 0
    : Math.max(1, Math.ceil(route.min * (1 - progress)));
  const eta = new Date(Date.now() + minutes * 60000).toLocaleTimeString(
    "en-IN",
    { hour: "numeric", minute: "2-digit" },
  );
  const steps = route.steps || [];
  const preview = !demo && !fix && !arrived;
  const next = preview
    ? steps[0]
    : steps.find((s) => s.offset > progress * metres - 4 && s.offset > 0);
  const turnDistance = next
    ? Math.max(0, next.offset - progress * metres)
    : remaining;
  const approaching = !!next && turnDistance <= 60;
  const instruction = arrived
    ? "You’ve arrived"
    : next?.text ||
      (steps.length
        ? "Continue to your destination"
        : "Follow the highlighted route");
  const heading = arrived
    ? trip[1]
    : preview
      ? "Route preview"
      : turnDistance <= 10 && next
        ? "Now"
        : format(turnDistance);
  const maneuver = next?.maneuver || "";
  const Icon = arrived
    ? Flag
    : /LEFT/i.test(maneuver)
      ? CornerUpLeft
      : /RIGHT/i.test(maneuver)
        ? CornerUpRight
        : ArrowUp;
  const message = demo
    ? "Demo ride · simulated GPS"
    : problem || (!fix ? "Locating you…" : routing);
  const guidance = preview
    ? problem || "Starting navigation. Locating you."
    : arrived
      ? instruction
      : !demo && (!fix || routing)
        ? ""
        : instruction;
  useEffect(() => {
    if (!voice || !guidance) return;
    const departure =
      !preview && progress * metres < 20 && steps[0]?.offset === 0 && !arrived
        ? steps[0].text + ". "
        : "";
    const utterance = new SpeechSynthesisUtterance(
      departure +
        (preview || arrived || !next || approaching
          ? tr(guidance)
          : hindi
            ? heading + " के बाद, " + tr(guidance)
            : "In " + heading + ", " + guidance),
    );
    utterance.lang = hindi ? "hi-IN" : "en-IN";
    window.speechSynthesis.speak(utterance);
    return () => window.speechSynthesis.cancel();
  }, [voice, guidance, next?.offset, arrived, approaching]);
  const here = path.at(progress),
    ahead = path.at(
      Math.min(1, progress + Math.max(0.0001, 12 / Math.max(1, metres))),
    );
  const routeBearing =
    ((demo
      ? Math.atan2(ahead[0] - here[0], here[1] - ahead[1])
      : Math.atan2(
          (ahead[1] - here[1]) * Math.cos((here[0] * Math.PI) / 180),
          ahead[0] - here[0],
        )) *
      180) /
    Math.PI;
  const navigation = {
    point: demo ? path.at(progress) : fix?.point,
    center: !overview && fix ? center : null,
    heading: arrived
      ? null
      : Number.isFinite(fix?.heading) && fix.heading >= 0
        ? fix.heading
        : routeBearing,
  };
  return (
    <main
      className={
        "ride" +
        (localStorage.getItem("flow-theme") === "dark" ? " nightRide" : "")
      }
    >
      <div className="direction">
        <Icon size={36} />
        <div aria-live="polite">
          <strong>{fix && routing ? routing : tr(heading)}</strong>
          <div>{fix && routing ? trip[1] : tr(instruction)}</div>
        </div>
        {"speechSynthesis" in window && (
          <button
            aria-label={voice ? "Mute directions" : "Voice directions"}
            aria-pressed={voice}
            onClick={() => speak(!voice)}
          >
            {voice ? <Volume2 /> : <VolumeX />}
          </button>
        )}
        <button onClick={sos}>
          <ShieldPlus size={18} />
          SOS
        </button>
      </div>
      <div className="rideMap">
        <MapView
          data={{
            options: [route],
            alerts: route === data.options[id] ? data.alerts : [],
          }}
          id={0}
          {...{ demo, trip, api, navigation, alerts }}
        />
        {alternative &&
          fix &&
          !routing &&
          !arrived &&
          alternative.candidate.nearest(fix.point).gap < 80 && (
            <div className="gpsStatus" role="status">
              Faster route · ~{alternative.gain} min less than current ETA{" "}
              {alternative.fastest.toll != null
                ? " · toll ₹" + alternative.fastest.toll
                : " · check tolls"}
              <button
                onClick={() => {
                  completed.current += route.km * fraction;
                  replace(alternative.fastest);
                  advance(alternative.candidate.nearest(fix.point).f);
                  offer(null);
                }}
              >
                Use route
              </button>
              <button onClick={() => offer(null)}>Keep current</button>
            </div>
          )}
        {message && (!routing || preview) && (
          <div className="gpsStatus" role="status">
            {message}
            {problem && (
              <button
                onClick={() => {
                  warn("");
                  retry((i) => i + 1);
                }}
              >
                Retry GPS
              </button>
            )}
          </div>
        )}
        {!demo && fix && !arrived && (
          <>
            <button className="viewToggle" onClick={() => toggle(!overview)}>
              {overview ? <LocateFixed /> : <Route />}
              {overview ? "Recenter" : "Overview"}
            </button>
            <div
              className={
                "velocity" + (limit && fix.speed > limit ? " tooFast" : "")
              }
            >
              {limit && fix.speed > limit ? "Slow down · " : ""}
              {fix.speed ?? "—"} km/h{limit ? " · Limit " + limit : ""}
            </div>
          </>
        )}
        {list && (
          <div className="stepList">
            <button onClick={() => expand(false)}>
              <X /> Close directions
            </button>
            <h3>{trip[1]}</h3>
            {steps.length ? (
              <ol>
                {steps.map((step, i) => (
                  <li key={i} aria-current={step === next ? "step" : undefined}>
                    {step.text}
                  </li>
                ))}
              </ol>
            ) : (
              <p>No detailed turns available for this route.</p>
            )}
            {!demo && (
              <a
                href={
                  "https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=" +
                  encodeURIComponent(trip[1])
                }
                target="_blank"
                rel="noreferrer"
              >
                Navigate in Google Maps ↗
              </a>
            )}
          </div>
        )}
      </div>
      <RideSafety {...{ fix, limit, arrived, api, data, sos, stats }} />
      <footer>
        <progress max="1" value={progress} aria-label="Trip progress" />
        <button
          onClick={() => expand(!list)}
          aria-label="Directions"
          aria-expanded={list}
        >
          <List />
        </button>
        <div>
          <strong>{arrived ? "Arrived" : minutes + " min"}</strong>
          <div>
            {format(remaining)} · {arrived ? "Arrival" : "ETA"} {eta}
          </div>
          <small>{trip[1]}</small>
        </div>
        <button
          className="exitRide"
          onClick={() =>
            end({
              ...stats.current,
              km: completed.current + route.km * progress,
              arrived,
            })
          }
        >
          {tr(arrived ? "Done" : "End trip")}
        </button>
      </footer>
    </main>
  );
}
