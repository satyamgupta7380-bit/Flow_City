import { sample } from "./demo-routes.mjs";
import { cityName, config, title, forecastNote } from "./location.mjs";
import { lookup, localSuggestions, localHospitals } from "./locations.mjs";
import manifest from "./public/manifest.webmanifest.json" with { type: "json" };
import { phoneNumber, smsEnabled, sendSOS, callSOS } from "./emergency.mjs";
import { mobility } from "./mobility.mjs";
import express from "express";
import { createServer } from "node:http";
import { vehicleRoutes } from "./vehicles.mjs";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { rank, places, demoAlerts, corridors } from "./engine.mjs";
import * as api from "./providers.mjs";

const app = express(),
  env = process.env;
const demo = env.DEMO_MODE === "true" && env.NODE_ENV !== "production";
const sampleTraffic = demo || (!env.GOOGLE_MAPS_KEY && !env.TOMTOM_KEY);
const client = () =>
  createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
if (!demo && (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY))
  throw Error("Missing live settings. See README.md");
const sessions = new Map(),
  reviews = new Map();
const hour = () => (Date.now() / 3600000 + 5.5) % 24;
const forecast = (scores) =>
  new Promise((resolve) => {
    const child = execFile(
      env.PYTHON || "python",
      ["predict.py"],
      { timeout: 5000 },
      (err, out) => {
        try {
          resolve(err ? null : JSON.parse(out));
        } catch {
          resolve(null);
        }
      },
    );
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify({ hour: hour(), scores }));
  });
app.use(
  helmet({
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
  }),
  express.json({ limit: "5kb" }),
);
app.get("/city-config.js", (req, res) =>
  res
    .set("Cache-Control", "no-store")
    .type("js")
    .send(
      "window.flowCityConfig=" +
        JSON.stringify(config) +
        ";document.title=" +
        JSON.stringify(title + " · FlowCity") +
        ";",
    ),
);
app.get("/manifest.webmanifest", (req, res) =>
  res.json({ ...manifest, name: title }),
);
const server = createServer(app);
const vehicles = vehicleRoutes({
  app,
  server,
  sessions,
  demo,
  approved: approvedAuthority,
});
app.post("/api/vehicle-events", vehicles.callback);
app.use("/api", rateLimit({ windowMs: 60000, limit: 90 }), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    req.method !== "GET" &&
    (!(
      req.is("application/json") ||
      ([
        "/admin/vehicle-detection/video",
        "/admin/vehicle-detection/frame",
      ].includes(req.path) &&
        req.is("multipart/form-data") &&
        req.get("x-flow-upload") === "1")
    ) ||
      req.get("sec-fetch-site") === "cross-site")
  )
    return res.sendStatus(403);
  req.sid = req.headers.cookie?.match(/(?:^|; *)flow=([a-f0-9-]+)/)?.[1];
  const s = sessions.get(req.sid);
  if (s?.until > Date.now()) req.user = s.user;
  next();
});
setInterval(() => {
  for (let [id, s] of sessions) if (s.until < Date.now()) sessions.delete(id);
}, 60000).unref();
app.get("/api/status", (req, res) =>
  res.json({
    demo,
    sampleTraffic,
    statusProvider: env.GOOGLE_MAPS_KEY ? "Google" : "TomTom",
    user: req.user,
    places: Object.keys(places),
  }),
);
const validPortal = (role) => role === "customer" || role === "authority";
const redirectUrl =
  env.APP_URL || "http://127.0.0.1:" + (env.PORT || 3000) + "/";
function emailFailure(res, error) {
  if (error.code === "email_address_not_authorized")
    return res.status(400).json({
      error:
        "Email delivery is restricted. Ask the project owner to configure SMTP.",
    });
  if (error.code === "over_email_send_rate_limit" || error.status === 429)
    return res.status(429).json({
      error:
        error.code === "over_email_send_rate_limit"
          ? "Email limit reached. Check your inbox and spam for the latest link. If nothing arrived, try again in an hour."
          : "Too many requests. Check your inbox for an existing link before trying again later.",
    });
}
const emailLimit = rateLimit({
  windowMs: 60000,
  limit: 2,
  message: {
    error: "Check your inbox. Wait a minute before requesting another email.",
  },
});
app.post("/api/email-link", emailLimit, async (req, res) => {
  const { email, action } = req.body ?? {};
  if (
    demo ||
    typeof email !== "string" ||
    email.length > 254 ||
    !/^\S+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
    !["verify", "recover"].includes(action)
  )
    return res.status(400).json({ error: "Enter a valid email address." });
  const auth = client().auth;
  const { error } =
    action === "verify"
      ? await auth.resend({
          type: "signup",
          email: email.trim(),
          options: { emailRedirectTo: redirectUrl },
        })
      : await auth.resetPasswordForEmail(email.trim(), {
          redirectTo: redirectUrl,
        });
  if (error) {
    if (emailFailure(res, error)) return;
    if (error.status >= 500 || !error.status)
      return res
        .status(503)
        .json({ error: "Email service unavailable. Please try later." });
  }
  res.json({ ok: true });
});
app.post(
  "/api/new-password",
  rateLimit({ windowMs: 60000, limit: 5 }),
  async (req, res) => {
    const { access_token, refresh_token, password } = req.body ?? {};
    if (
      demo ||
      typeof password !== "string" ||
      password.length < 10 ||
      password.length > 128 ||
      typeof access_token !== "string" ||
      typeof refresh_token !== "string" ||
      !access_token ||
      !refresh_token
    )
      return res.status(400).json({
        error: "Use a valid email link and a password of 10–128 characters.",
      });
    const auth = client().auth;
    const { data, error } = await auth.setSession({
      access_token,
      refresh_token,
    });
    if (
      error ||
      !data.user?.email_confirmed_at ||
      data.session?.access_token !== access_token
    )
      return res.status(403).json({
        error: "This link has expired. Request a new password reset email.",
      });
    const updated = await auth.updateUser({ password });
    if (updated.error)
      return res.status(400).json({
        error: "Use a different strong password or request a fresh reset link.",
      });
    for (const [sid, s] of sessions)
      if (s.user.id === data.user.id) sessions.delete(sid);
    await auth.signOut();
    res.json({ ok: true });
  },
);
function startSession(req, res, user) {
  const id = randomUUID();
  sessions.delete(req.sid);
  sessions.set(id, { user, until: Date.now() + 3600000 });
  res
    .cookie("flow", id, {
      httpOnly: true,
      sameSite: "strict",
      secure: env.NODE_ENV === "production",
      maxAge: 3600000,
    })
    .json(user);
}
function account(u, role, authority = false) {
  return {
    id: u.id,
    name: u.email,
    authority,
    role,
    display:
      typeof u.user_metadata?.full_name === "string"
        ? u.user_metadata.full_name.slice(0, 50)
        : undefined,
  };
}
app.post(
  "/api/signup",
  rateLimit({
    windowMs: 900000,
    limit: 5,
    message: { error: "Too many signup attempts. Try again in 15 minutes." },
  }),
  async (req, res) => {
    if (demo)
      return res.status(403).json({ error: "Use the live app to register." });
    const { email, password, role, name, department } = req.body ?? {};
    const textOK = (s, max) =>
      typeof s === "string" && s.trim().length >= 2 && s.length <= max;
    if (
      !validPortal(role) ||
      (name != null && name !== "" && !textOK(name, 80)) ||
      !textOK(email, 254) ||
      !/^\S+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      (role === "authority" &&
        department != null &&
        department !== "" &&
        !textOK(department, 100))
    )
      return res.status(400).json({
        error:
          "Enter a valid email. Optional details must have at least two characters.",
      });
    if (
      typeof password !== "string" ||
      password.length < 10 ||
      password.length > 128
    )
      return res
        .status(400)
        .json({ error: "Use a password with 10 to 128 characters." });
    // Registration does not prove inbox ownership. Only a separate DB grant permits reviews.
    const { data, error } = await client().auth.admin.createUser({
      email: email.trim().toLowerCase(),
      password,
      email_confirm: true,
      app_metadata: { portal: role },
      user_metadata: {
        ...(name ? { full_name: name.trim() } : {}),
        requested_role: role,
        ...(role === "authority" && department
          ? { department: department.trim() }
          : {}),
      },
    });
    if (error) {
      if (["email_exists", "user_already_exists"].includes(error.code))
        return res.status(409).json({
          error:
            "This email is already registered. Sign in or reset your password.",
        });
      const messages = {
        weak_password:
          "Please use a stronger password with letters, numbers and symbols.",
        email_address_invalid: "Enter a valid email address.",
      };
      return res.status(400).json({
        error:
          messages[error.code] ||
          "Registration failed. Check your email and try again later.",
      });
    }
    if (!data.user?.id) throw Error();
    startSession(req, res.status(201), account(data.user, role));
  },
);
app.post(
  "/api/login",
  rateLimit({
    windowMs: 60000,
    limit: 10,
    message: { error: "Too many sign-in attempts. Wait one minute and retry." },
  }),
  async (req, res) => {
    const { email, password, role } = req.body;
    let user;
    if (demo)
      user = {
        name: role === "authority" ? "City Authority" : "Aarav Sharma",
        authority: role === "authority",
      };
    else {
      if (!validPortal(role))
        return res
          .status(400)
          .json({ error: "Choose Customer or Authority before signing in." });
      if (typeof email !== "string" || typeof password !== "string")
        return res.sendStatus(400);
      const { data, error } = await client().auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error && error.code !== "invalid_credentials") {
        if (error.code === "email_not_confirmed")
          return res.status(403).json({
            error: "Verify your email using the signup link before signing in.",
          });
        if (error.status === 429)
          return res.status(429).json({
            error: "Sign-in temporarily limited. Please try again in a minute.",
          });
        return res.status(503).json({
          error:
            "Sign-in service unavailable. Check the Supabase connection and Auth settings.",
        });
      }
      if (error)
        return res
          .status(401)
          .json({ error: "Sign-in failed. Check your credentials." });
      const grant = await client()
        .from("authorities")
        .select("user_id")
        .eq("user_id", data.user.id)
        .maybeSingle();
      if (grant.error) throw Error();
      const portal = grant.data
        ? "authority"
        : (data.user.app_metadata?.portal ??
          (data.user.user_metadata?.requested_role === "authority"
            ? "authority"
            : "customer"));
      if (role !== portal)
        return res.status(403).json({
          error:
            portal === "authority"
              ? "Use the Authority portal to sign in."
              : "Use the Customer portal to sign in.",
        });
      user = account(data.user, role, !!grant.data);
    }
    startSession(req, res, user);
  },
);
app.post("/api/logout", (req, res) => {
  sessions.delete(req.sid);
  res.clearCookie("flow").json({});
});
import { sharing } from "./sharing.mjs";
const liveLink = sharing(app, sessions);
app.use("/api", (req, res, next) =>
  req.user ? next() : res.status(401).json({ error: "Sign in to continue" }),
);
app.post(
  "/api/suggest",
  rateLimit({ windowMs: 60000, limit: 50 }),
  async (req, res) => {
    const { query } = req.body ?? {};
    if (
      typeof query !== "string" ||
      query.trim().length < 3 ||
      query.length > 160
    )
      return res.sendStatus(400);
    res.json(
      sampleTraffic
        ? { items: localSuggestions(query), provider: "OpenStreetMap" }
        : await api.suggest(query.trim()),
    );
  },
);
const configured = () => !demo && smsEnabled(env);
async function savedContact(id) {
  const { data, error } = await client().auth.admin.getUserById(id);
  if (error || !data.user) throw Error();
  const m = data.user.app_metadata || {};
  return [
    m.emergency_contact,
    ...(Array.isArray(m.emergency_extra) ? m.emergency_extra.slice(0, 2) : []),
  ]
    .map(phoneNumber)
    .filter(Boolean);
}
app.get("/api/contact", async (req, res) => {
  const [phone = "", ...extra] = demo ? [] : await savedContact(req.user.id);
  res.json({ phone, extra, enabled: configured() });
});
app.post(
  "/api/contact",
  rateLimit({ windowMs: 60000, limit: 5 }),
  async (req, res) => {
    const phone = req.body?.phone === "" ? "" : phoneNumber(req.body?.phone);
    const list = req.body?.extra ?? [];
    const extra = Array.isArray(list) ? list.map(phoneNumber) : [null];
    if (
      demo ||
      phone === null ||
      extra.length > 2 ||
      extra.includes(null) ||
      (!phone && extra.length) ||
      new Set([phone, ...extra]).size !== extra.length + 1
    )
      return res
        .status(400)
        .json({ error: "Enter a valid phone number with country code." });
    const { error } = await client().auth.admin.updateUserById(req.user.id, {
      app_metadata: {
        emergency_contact: phone || null,
        emergency_extra: extra,
      },
    });
    if (error) throw Error();
    res.json({ phone, extra, enabled: configured() });
  },
);
const recent = new Map();
app.post(
  ["/api/sos", "/api/sos/call"],
  rateLimit({
    windowMs: 60000,
    limit: 4,
    message: { error: "Too many SOS requests. Share manually." },
  }),
  async (req, res) => {
    const voice = req.path === "/api/sos/call";
    const { lat, lng } = req.body ?? {};
    if (
      demo ||
      (!voice &&
        (!Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          Math.abs(lat) > 90 ||
          Math.abs(lng) > 180))
    )
      return res.sendStatus(400);
    if (!voice) board.share(req.user, lat, lng);
    const contacts = await savedContact(req.user.id),
      phone = contacts[0];
    if (!phone) return res.json({ status: "missing" });
    if (!configured()) return res.json({ status: "disabled", phone });
    const prefix = voice ? "voice:" : "sms:";
    const user = prefix + req.user.id;
    if (recent.has(user)) return res.json({ status: "cooldown", phone });
    function reserve(key) {
      recent.set(key, true);
      setTimeout(() => recent.delete(key), 60000).unref();
    }
    reserve(user);
    const results = await Promise.all(
      contacts.map(async (n) => {
        if (recent.has(prefix + n)) return "cooldown";
        reserve(prefix + n);
        return (
          voice
            ? callSOS(env, n)
            : sendSOS(env, n, lat, lng, liveLink(req.sid, redirectUrl))
        ).catch(() => "unknown");
      }),
    );
    if (results.length > 1)
      return res.json({ phone, status: results[0], results });
    const status = results[0];
    res.json({ phone, status });
  },
);
async function approvedAuthority(user) {
  if (!user?.authority) return false;
  if (demo) return true;
  const { data, error } = await client()
    .from("authorities")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw Error();
  return !!data;
}
app.use("/api/admin", async (req, res, next) => {
  if (!req.user.authority) return res.sendStatus(403);
  if (!(await approvedAuthority(req.user))) {
    sessions.delete(req.sid);
    return res.sendStatus(401);
  }
  next();
});
app.use(vehicles.base, vehicles.router);
app.post("/api/routes", async (req, res) => {
  const { from, to, phase, position } = req.body;
  if (
    position !== undefined &&
    (sampleTraffic ||
      !Array.isArray(position) ||
      position.length !== 2 ||
      !position.every(Number.isFinite) ||
      Math.abs(position[0]) > 85 ||
      Math.abs(position[1]) > 180)
  )
    return res.status(400).json({ error: "Invalid GPS location." });
  if (
    ![from, to].every(
      (x) =>
        typeof x === "string" &&
        x.trim() &&
        x.length < 160 &&
        (!sampleTraffic || Object.hasOwn(places, x)),
    ) ||
    from === to
  )
    return res.status(400).json({ error: "Choose two different locations." });
  const routes = sampleTraffic
    ? sample(from, to, phase)
    : await api.directions(
        position ?? from,
        to,
        false,
        req.body.language === "hi" ? "hi" : "en",
      );
  const points = routes[0].pts;
  const feed = sampleTraffic
    ? demoAlerts
    : await api
        .incidents(points[Math.floor(points.length / 2)])
        .catch(() => null);
  const traffic =
    !sampleTraffic && routes[0].provider === "TomTom"
      ? feed
          ?.filter((a) => a.category === 6)
          .map(({ line, severity }) => ({ line, severity }))
      : undefined;
  const alerts = sampleTraffic
    ? feed
    : (feed
        ?.filter((a) =>
          routes.some((r) =>
            r.pts.some(
              ([y, x]) => Math.hypot(y - a.point[0], x - a.point[1]) < 0.004,
            ),
          ),
        )
        .sort((a, b) => Number(a.category === 6) - Number(b.category === 6))
        .slice(0, 20)
        .map(({ line, ...a }) => a) ?? null);
  const profile = board.profile(req.user);
  const options = rank(routes, alerts || [], profile);
  options.push(...routes.filter((r) => !options.some((o) => o.pts === r.pts)));
  const predictions = await forecast(options.map((o) => o.score));
  const costs = predictions?.map(
    (p, i) => options[i].min + (options[i].min * (p[1] - p[0])) / 200,
  );
  const suggested = costs
    ? costs.indexOf(Math.min(...costs.slice(0, 3)))
    : null;
  res.json({
    options: options.map((o) => ({
      ...o,
      unit: profile.vehicle === "Electric" ? "kWh" : "L",
      cost: o.fuel * profile.price,
      carbon: o.fuel * profile.co2,
    })),
    preference: profile.preference,
    timer: profile.timer,
    stopMinutes: profile.stopMinutes,
    traffic,
    alerts,
    forecast: predictions,
    forecastNote,
    suggested,
    hour: Math.floor(hour()),
    minute: Math.floor(hour() * 60) % 60,
  });
});
app.get("/api/map", async (req, res) => {
  let { lat, lng, z } = req.query;
  if (
    demo ||
    !(
      Math.abs(+lat) <= 85 &&
      Math.abs(+lng) <= 180 &&
      Number.isInteger(+z) &&
      +z >= 1 &&
      +z <= 20
    )
  )
    return res.sendStatus(400);
  const { width = 640, height = 520 } = req.query;
  const tom = req.query.provider === "TomTom";
  if (
    ![+width, +height].every(
      (n) =>
        Number.isInteger(n) && n >= (tom ? 128 : 1) && n <= (tom ? 1280 : 640),
    )
  )
    return res.sendStatus(400);
  res
    .type("png")
    .send(await api.map(+lat, +lng, +z, req.query.provider, +width, +height));
});
app.post("/api/gps", async (req, res) => {
  let { lat, lng, type } = req.body;
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  )
    return res.sendStatus(400);
  if (sampleTraffic)
    return res.json(
      type === "hospital" ? { list: localHospitals([lat, lng]) } : {},
    );
  res.json(
    type === "hospital"
      ? { list: await api.hospitals(lat, lng) }
      : { limit: await api.limit(lat, lng) },
  );
});
let snapshot, pending;
async function measure() {
  const results = await Promise.allSettled(
    corridors.map(async ([a, b], i) => {
      const route = sampleTraffic
        ? sample(a, b)[0]
        : (await api.directions(lookup(a), lookup(b), true))[0];
      const score = sampleTraffic
        ? [64, 32, 76, 48, 24][i % 5]
        : rank([route])[0].score;
      return {
        pts: route.pts,
        provider: route.provider,
        zone: a + " → " + b,
        score,
        min: route.min,
        point: sampleTraffic ? places[a] : lookup(a),
      };
    }),
  );
  const rows = results
    .filter((r) => r.status === "fulfilled")
    .map((r) => r.value);
  if (!rows.length) throw results[0].reason;
  const unavailable = corridors
    .filter((_, i) => results[i].status === "rejected")
    .map((c) => c.join(" → "));
  const predictions = await forecast(rows.map((r) => r.score));
  rows.forEach((r, i) => {
    r.next = predictions?.[i][1] ?? null;
    r.suggestion =
      r.next === null
        ? "Forecast unavailable"
        : r.next >= 60
          ? "Review diversion options and signal timing"
          : r.next >= 40
            ? "Monitor queues before the next peak"
            : "Maintain current traffic plan";
  });
  snapshot = {
    sampleTraffic,
    forecastNote,
    rows,
    unavailable,
    time: Date.now(),
  };
  board.sample(snapshot);
}
async function update() {
  if (!snapshot || Date.now() - snapshot.time > 300000) {
    pending ??= measure().finally(() => {
      pending = null;
    });
    await pending;
  }
}
const board = mobility(app, {
  demo,
  sampleTraffic,
  sessions,
  city: async () => {
    await update();
    return snapshot;
  },
});
app.get("/api/heat", async (req, res) => {
  await update();
  res.json(
    snapshot.rows.map(({ point, score, zone, provider }) => ({
      point,
      score,
      zone,
      provider,
    })),
  );
});
app.get("/api/traffic-preview", async (req, res) => {
  if (req.user.role !== "authority") return res.sendStatus(403);
  await update();
  const rows = snapshot.rows.map(
    ({ zone, min, score, next, suggestion, provider }) => ({
      zone,
      min,
      score,
      next,
      suggestion,
      provider,
    }),
  );
  res.json({
    rows,
    time: snapshot.time,
    unavailable: snapshot.unavailable,
    reviews: [],
  });
});
app.get("/api/admin", async (req, res) => {
  await update();
  const saved = demo
    ? { data: [...reviews.values()] }
    : await client().from("reviews").select("zone,decision,suggestion");
  if (saved.error) throw Error();
  res.json({
    ...snapshot,
    reviews: saved.data.filter((r) =>
      corridors.some((c) => c.join(" → ") === r.zone),
    ),
  });
});
app.post("/api/admin/review", async (req, res) => {
  const { zone, decision } = req.body;
  const row = snapshot?.rows.find((r) => r.zone === zone);
  if (
    !row ||
    row.next === null ||
    !["Reviewed", "Escalated"].includes(decision)
  )
    return res.sendStatus(400);
  const entry = {
    zone,
    decision,
    suggestion: row.suggestion,
    updated_at: new Date(),
  };
  if (demo) reviews.set(zone, entry);
  else if (
    (
      await client()
        .from("reviews")
        .upsert({ ...entry, reviewer: req.user.id })
    ).error
  )
    throw Error();
  res.json(entry);
});
app.use("/api", (req, res) => res.sendStatus(404));
app.use(express.static("dist", { dotfiles: "deny" }));
app.use((err, req, res, next) =>
  res.status(502).json({
    error: err.providerCode
      ? "Map service rejected the request (" +
        err.providerCode +
        "). Check API access and billing."
      : err.message === "Destination outside service area"
        ? "Choose a destination within " + cityName
        : err.message === "No routes"
          ? "No driving route found. Include the city in both addresses."
          : "Service unavailable. Please retry shortly.",
  }),
);
server.listen(Number(env.PORT) || 3000, env.HOST || "127.0.0.1", () =>
  console.log("FlowCity running in " + (demo ? "demo" : "live") + " mode"),
);
