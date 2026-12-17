import { sample } from "./demo-routes.mjs";
import { lookup } from "./locations.mjs";
import { center, cityName } from "./location.mjs";
const [a, b] = [lookup("Rajwada"), lookup("Vijay Nagar Square")];
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
test("Google static map keeps the requested aspect ratio at double resolution", async (t) => {
  const { map } = await import("./providers.mjs?resize");
  t.mock.method(globalThis, "fetch", async (url) => {
    const params = new URL(url).searchParams;
    assert.equal(params.get("size"), "640x360");
    assert.equal(params.get("scale"), "2");
    return new Response("map", { headers: { "content-type": "image/png" } });
  });
  await map(...center, 13, "Google", 640, 360);
});
test(
  "both portals register and sign in without email, while admin reviews stay protected",
  { timeout: 15000 },
  async (t) => {
    const registrations = [];
    const mock = createServer(async (req, res) => {
      let text = "";
      for await (const chunk of req) text += chunk;
      const payload = JSON.parse(text || "{}");
      res.setHeader("content-type", "application/json");
      if (req.url.startsWith("/auth/v1/admin/users")) {
        if (payload.email === "limited@example.com") {
          res.writeHead(422, { "X-Supabase-Api-Version": "2024-01-01" });
          return res.end(
            JSON.stringify({
              code: "email_exists",
              msg: "Email already registered",
            }),
          );
        }
        registrations.push(payload);
        return res.end(
          JSON.stringify({
            id: "test",
            email: payload.email,
            identities: [{}],
            user_metadata: payload.user_metadata,
          }),
        );
      }
      if (req.url.startsWith("/auth/v1/resend") && payload.type === "signup")
        return res.end("{}");
      if (req.url.startsWith("/auth/v1/recover")) return res.end("{}");
      if (req.url.startsWith("/auth/v1/token")) {
        return res.end(
          JSON.stringify({
            access_token: "test",
            refresh_token: "test",
            expires_in: 3600,
            user: {
              id: "test",
              email: payload.email,
              app_metadata: { portal: payload.email.split("@")[0] },
            },
          }),
        );
      }
      if (req.method === "GET" && req.url.startsWith("/rest/v1/authorities"))
        return res.end("[]");
      res.writeHead(400);
      res.end("{}");
    });
    mock.listen(0, "127.0.0.1");
    await once(mock, "listening");
    t.after(() => mock.close());
    const p = spawn(process.execPath, ["server.mjs"], {
      env: {
        ...process.env,
        PORT: "31489",
        HOST: "127.0.0.1",
        DEMO_MODE: "false",
        SUPABASE_URL: "http://127.0.0.1:" + mock.address().port,
        SUPABASE_SERVICE_ROLE_KEY: "mock-only",
        GOOGLE_MAPS_KEY: "mock-only",
      },
    });
    t.after(() => p.kill());
    await once(p.stdout, "data");
    const call = (path, role, extras = {}) =>
      fetch("http://127.0.0.1:31489/api/" + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "tester@example.com",
          password: "OnlyForTesting1!",
          name: "Tester",
          role,
          ...extras,
        }),
      });
    assert.equal((await call("signup", "admin")).status, 400);
    const limited = await call("signup", "customer", {
      email: "limited@example.com",
    });
    assert.equal(limited.status, 409);
    assert.match((await limited.json()).error, /already registered/);
    for (const action of ["verify", "recover"])
      assert.equal(
        (await call("email-link", "customer", { action })).status,
        200,
      );
    assert.equal((await call("new-password", "customer")).status, 400);

    for (const role of ["customer", "authority"]) {
      const email = role + "@example.com";
      const r = await call("signup", role, {
        email,
        name: "",
        authority: true,
      });
      assert.equal(r.status, 201);
      assert.match(r.headers.get("set-cookie"), /HttpOnly/);
      const user = await r.json();
      assert.deepEqual(user, {
        id: "test",
        name: email,
        role,
        authority: false,
      });
      const login = await call("login", role, { email });
      assert.deepEqual(await login.json(), user);
      const cookie = login.headers.get("set-cookie").split(";")[0];
      const admin = await fetch("http://127.0.0.1:31489/api/admin", {
        headers: { cookie },
      });
      assert.equal(admin.status, 403);
      const blocked = await call(
        "login",
        role === "authority" ? "customer" : "authority",
        { email },
      );
      assert.equal(blocked.status, 403);
      assert.equal(blocked.headers.get("set-cookie"), null);
    }
    assert.equal(registrations.length, 2);
    for (const payload of registrations) {
      assert.equal(payload.email_confirm, true);
      assert.deepEqual(payload.app_metadata, {
        portal: payload.email.split("@")[0],
      });
      assert.deepEqual(payload.user_metadata, {
        requested_role: payload.app_metadata.portal,
      });
    }
  },
);
import { rank, demoAlerts, decode } from "./engine.mjs";
test("Google access denial uses a live TomTom route and matching base map", async (t) => {
  const prev = process.env.TOMTOM_KEY;
  process.env.TOMTOM_KEY = "test";
  t.after(() => {
    if (prev === undefined) delete process.env.TOMTOM_KEY;
    else process.env.TOMTOM_KEY = prev;
  });
  const providers = await import("./providers.mjs?fallback");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const u = new URL(url);
    calls.push(u.hostname);
    if (u.hostname === "routes.googleapis.com")
      return Response.json(
        { error: { details: [{ reason: "ACCESS_DENIED" }] } },
        { status: 403 },
      );
    assert.equal(u.hostname, "api.tomtom.com");
    if (u.pathname.includes("staticimage")) {
      assert.equal(u.searchParams.get("width"), "1018");
      return new Response("map");
    }
    assert.equal(u.searchParams.get("traffic"), "true");
    return Response.json({
      routes: [
        {
          summary: {
            lengthInMeters: 6100,
            travelTimeInSeconds: 1500,
            noTrafficTravelTimeInSeconds: 900,
          },
          legs: [
            {
              points: [
                { latitude: a[0], longitude: a[1] },
                { latitude: b[0], longitude: b[1] },
              ],
            },
          ],
          sections: [
            {
              sectionType: "TRAFFIC",
              startPointIndex: 0,
              endPointIndex: 1,
              magnitudeOfDelay: 3,
            },
          ],
        },
      ],
    });
  });
  const [route] = await providers.directions(
    "Rajwada, " + cityName,
    "Vijay Nagar Square, " + cityName,
  );
  assert.equal(route.provider, "TomTom");
  assert.equal(route.min, 25);
  assert.equal(route.base, 15);
  assert.equal(route.segments[0].speed, "TRAFFIC_JAM");
  assert.equal(
    (await providers.map(...center, 13, route.provider, 1018, 657)).toString(),
    "map",
  );
  assert.equal(calls.length, 3);
});
test("sample route ranking and reroute", () => {
  const routes = sample("Rajwada", "Vijay Nagar Square");
  assert(routes.every((r) => r.pts.length > 20 && r.km > 0));
  const options = rank(routes, demoAlerts, { mileage: 14 });
  assert.equal(options[2].km, Math.min(...routes.map((r) => r.km)));
  assert.deepEqual(
    options.map((x) => x.min),
    [24, 29, 32],
  );
  assert.equal(rank(sample("Rajwada", "Vijay Nagar Square", 1))[0].min, 29);
  assert.deepEqual(decode("_p~iF~ps|U"), [[38.5, -120.2]]);
});
test(
  "demo API, role boundaries, forecasting and secret isolation",
  { timeout: 20000 },
  async (t) => {
    const p = spawn(process.execPath, ["server.mjs"], {
      env: {
        ...process.env,
        DEMO_MODE: "true",
        NODE_ENV: "test",
        PORT: "31491",
        HOST: "127.0.0.1",
      },
    });
    t.after(() => p.kill());
    await once(p.stdout, "data");
    let cookie = "";
    const call = (path, obj) =>
      fetch("http://127.0.0.1:31491/" + path, {
        headers: { cookie, "content-type": "application/json" },
        method: obj ? "POST" : "GET",
        body: JSON.stringify(obj),
      });
    assert.equal((await call(".env")).status, 404);
    assert.equal((await call("server.mjs")).status, 404);
    assert.equal((await call("api/admin")).status, 401);
    const login = async (role) => {
      cookie = (await call("api/login", { role })).headers
        .get("set-cookie")
        .split(";")[0];
    };
    await login("commuter");
    assert.equal((await call("api/admin")).status, 403);
    assert.equal((await call("api/admin/review", {})).status, 403);
    const data = await (
      await call("api/routes", { from: "Rajwada", to: "Vijay Nagar Square" })
    ).json();
    assert.equal(data.forecast[0].length, 25);
    assert.equal(data.alerts.length, 3);
    const post = async (path, obj) => {
      const r = await call("api/" + path, obj);
      assert.equal(r.status, 200, path);
      return r.json();
    };
    const commuter = cookie;
    await post("preferences", {
      vehicle: "Electric",
      price: 8,
      mileage: 5,
      co2: 0,
      preference: 2,
      timer: 15,
      medical: "private",
    });
    const route = await post("routes", {
      from: "Rajwada",
      to: "Vijay Nagar Square",
    });
    assert.equal(route.options[0].unit, "kWh");
    assert.equal(route.preference, 2);
    const { id } = await post("ride", {
      action: "start",
      from: "Station",
      to: "Test",
    });
    const { token } = await post("sharing", {
      action: "start",
      point: center,
    });
    cookie = "";
    assert.deepEqual((await post("watch", { token })).point, center);
    assert.equal(
      (await call("api/sharing", { action: "pulse", token, point: [10, 70] }))
        .status,
      401,
    );
    cookie = commuter;
    await post("report", {
      category: "Accident",
      area: "Junction test",
      detail: "Review",
    });
    cookie = "";
    await login("authority");
    const ops = await post("admin/operations");
    assert.equal(ops.active, 1);
    const target = { team: "Traffic patrol", phone: "9876543210", revision: 0 };
    assert.equal(
      (await call("api/admin/team-phone", { ...target, phone: "123" })).status,
      400,
    );
    await post("admin/team-phone", target);
    const after = await post("admin/operations");
    assert.equal(
      after.channels.find((t) => t.id === "traffic patrol").phoneLast4,
      "3210",
    );
    assert.ok(!JSON.stringify(after).includes(target.phone));
    assert.equal((await call("api/admin/team-phone", target)).status, 409);
    assert.equal((await post("desk")).prefs.medical, "");
    assert.equal(
      (await call("api/sharing", { action: "pulse", token, point: [10, 70] }))
        .status,
      410,
    );
    const event = ops.events.find((e) => e.area === "Junction test");
    const assignment = {
      id: event.id,
      team: "Patrol 2",
      priority: "Urgent",
      note: "Private handover",
      revision: 0,
    };
    await post("admin/follow", { team: "PATROL  2", follow: true });
    const saved = await post("admin/incidents", assignment);
    assert.equal(saved.notification.members, 1);
    assert.equal(saved.notification.sms, "off");
    const alerts = async () => (await post("admin/operations")).alerts;
    const [message] = await alerts();
    assert.ok(message.following);
    assert.equal(message.incident, event.id);
    assert.equal(message.note, undefined);
    await post("admin/acknowledge", { seq: message.seq });
    assert.ok((await alerts())[0].ack);
    assert.equal(
      (await call("api/admin/acknowledge", { seq: message.seq })).status,
      409,
    );
    assert.equal((await call("api/admin/incidents", assignment)).status, 409);
    const logPath = "admin/incidents/" + event.id + "/history";
    assert.equal((await post(logPath))[0].note, assignment.note);
    await post("admin/decision", { id: event.id, status: "Verified" });
    assert.equal((await alerts()).length, 1);
    await post("admin/publish", {
      kind: "closure",
      area: "Test",
      detail: "Use diversion",
      hours: 1,
    });
    const staff = cookie;
    cookie = commuter;
    await post("sharing", { action: "stop", token });
    assert.equal((await call("api/watch", { token })).status, 410);
    await post("ride", {
      action: "finish",
      id,
      km: 10,
      toll: 5,
      overs: 2,
      peak: 61,
    });
    assert.equal((await call("api/" + logPath)).status, 403);
    assert.equal((await call("api/admin/incidents", assignment)).status, 403);
    assert.equal(
      (await call("api/admin/follow", { team: "Patrol 2", follow: true }))
        .status,
      403,
    );
    assert.equal(
      (await call("api/admin/team-phone", { ...target, revision: 1 })).status,
      403,
    );
    const desk = await post("desk");
    assert.ok(
      !JSON.stringify(desk).includes(assignment.team) &&
        !JSON.stringify(desk).includes(assignment.note),
    );
    assert.ok(desk.feed.some((e) => e.detail === "Use diversion"));
    assert.ok(
      desk.feed.some((e) => e.id === event.id && e.status === "Verified"),
    );
    const ride = desk.history.find((r) => r.id === id);
    assert.equal(ride.cost, 21);
    assert.equal(ride.overs, 2);
    cookie = staff;
    await post("admin/decision", { id: event.id, status: "Resolved" });
    assert.equal((await alerts()).length, 0);
    const log = await post(logPath);
    assert.deepEqual(
      log.map((h) => h.state),
      ["Resolved", "Verified", "Pending"],
    );
    assert.equal(log[0].team, assignment.team);
    assert.equal((await call("api/admin/incidents", assignment)).status, 400);
    for (const [fmt, magic] of [
      ["pdf", "%PDF"],
      ["xlsx", "PK"],
    ]) {
      const r = await call("api/admin/history?period=month&format=" + fmt);
      assert.equal(
        Buffer.from(await r.arrayBuffer())
          .subarray(0, magic.length)
          .toString(),
        magic,
      );
    }

    const { rows } = await (await call("api/admin")).json();
    assert.equal(rows.length, 5);
    assert.equal(
      (
        await call("api/admin/review", {
          zone: rows[0].zone,
          decision: "Reviewed",
        })
      ).status,
      200,
    );
    await call("api/logout", {});
    assert.equal((await call("api/admin")).status, 401);
  },
);

test("SOS sends only the saved number and location through a mocked SMS gateway", async (t) => {
  const { phoneNumber, sendSOS } = await import("./emergency.mjs");
  assert.equal(phoneNumber("98765 43210"), "+919876543210");
  assert.equal(phoneNumber("no"), null);
  const env = {
    TWILIO_ACCOUNT_SID: "AC" + "0".repeat(32),
    TWILIO_AUTH_TOKEN: "test",
    TWILIO_FROM_NUMBER: "+12025550121",
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).hostname, "api.twilio.com");
    assert.equal(options.body.get("To"), "+12025550123");
    assert(
      options.body.get("Body").includes(a.map((n) => n.toFixed(6)).join(",")),
    );
    return Response.json({ sid: "test", status: "queued" });
  });
  assert.equal(await sendSOS(env, "+12025550123", ...a), "queued");
  await assert.rejects(sendSOS(env, "+12025550123", 91, center[1]));
});

test("SOS voice uses fixed TwiML and distinguishes trial rejection from queued calls", async (t) => {
  const { callSOS } = await import("./emergency.mjs");
  const env = {
    TWILIO_ACCOUNT_SID: "AC" + "0".repeat(32),
    TWILIO_AUTH_TOKEN: "test",
    TWILIO_FROM_NUMBER: "+12025550121",
  };
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    assert.ok(url.endsWith("/Calls.json"));
    assert.equal(body.get("To"), "+12025550123");
    assert.match(
      body.get("Twiml"),
      /voice="Polly.Aditi" language="hi-IN" loop="2"/,
    );
    assert.match(
      body.get("Twiml"),
      /मुसीबत में हैं। कृपया उन्हें तुरंत फ़ोन करें और उनकी मदद करें/,
    );
    return count++
      ? Response.json({ code: 21219 }, { status: 400 })
      : Response.json({ sid: "test", status: "queued" });
  });
  assert.equal(await callSOS(env, "+12025550123"), "requested");
  assert.equal(await callSOS(env, "+12025550123"), "unverified");
  await assert.rejects(callSOS(env, "112"));
});
test("Team SMS uses only the configured phone and excludes private notes", async (t) => {
  const { teams } = await import("./teams.mjs");
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  let changePhone;
  const app = {
    post(path, handler) {
      if (path === "/api/admin/team-phone") changePhone = handler;
    },
  };
  const env = {
    TEAM_SMS_JSON: JSON.stringify({ "Traffic patrol": "+12025550123" }),
    TWILIO_ACCOUNT_SID: "AC" + "0".repeat(32),
    TWILIO_AUTH_TOKEN: "test",
    TWILIO_FROM_NUMBER: "+12025550121",
  };
  const inbox = teams(app, db, false, (u) => u.id, env);
  const change = (phone, revision) =>
    changePhone(
      {
        user: { id: "test" },
        body: { phone, team: "Traffic patrol", revision },
      },
      { json: (result) => assert.equal(result.ok, true) },
    );
  change("+12025550125", 0);
  change("+12025550126", 1);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    calls++;
    assert.equal(body.get("To"), "+12025550126");
    assert.match(body.get("Body"), /Urgent Accident/);
    assert.ok(!body.get("Body").includes("secret"));
    return Response.json({ sid: "test", status: "queued" });
  });
  const details = {
    id: "abcdef123",
    category: "Accident",
    priority: "Urgent",
    note: "secret",
  };
  const result = await inbox.notify(
    inbox.record(1, details.id, "", "TRAFFIC patrol"),
    details,
  );
  assert.equal(result.sms, "queued");
  change(null, 2);
  const restarted = teams(app, db, false, (u) => u.id, env);
  assert.equal(
    restarted.record(4, details.id, "", "Traffic patrol").sms,
    "off",
  );
  assert.equal(
    inbox.record(2, details.id, "Traffic patrol", "traffic  patrol"),
    undefined,
  );
  assert.equal(
    (
      await inbox.notify(
        inbox.record(3, details.id, "Traffic patrol", "+12025550124"),
        details,
      )
    ).sms,
    "off",
  );
  assert.equal(calls, 1);
});

test("City seed is repeatable, in bounds and contains no invented CCTV", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { master, localSuggestions, localHospitals } =
    await import("./locations.mjs");
  const { seedCity } = await import("./seed-city.mjs");
  const { inside } = await import("./location.mjs");
  const db = new DatabaseSync(":memory:");
  seedCity(db, true);
  seedCity(db, true);
  const places = db.prepare("select * from city_locations").all();
  assert.equal(
    places.length,
    master.junctions.length + master.hospitals.length + master.roads.length,
  );
  assert(
    places.every((x) => inside([x.lat, x.lng]) && /^(node|way)\//.test(x.osm)),
  );
  const sources = db.prepare("select * from cameras").all();
  assert.equal(sources.length, master.corridors.length);
  assert(
    sources.every(
      (c) => c.sourceType === "uploaded_video" && inside([c.lat, c.lng]),
    ),
  );
  assert.deepEqual(lookup(localSuggestions("Vijay Nag")[0]), b);
  assert(localHospitals(center).some((h) => h.name === "MY Hospital"));
  db.close();
});
test("Provider search rectangle, IN filter and traffic bounding box", async (t) => {
  const { south, west, north, east, country } = await import("./location.mjs");
  const old = process.env.TOMTOM_KEY;
  process.env.TOMTOM_KEY = "fixture";
  t.after(() => {
    if (old === undefined) delete process.env.TOMTOM_KEY;
    else process.env.TOMTOM_KEY = old;
  });
  const api = await import("./providers.mjs?citybounds");
  let query, bbox;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url.includes("autocomplete")) {
      query = JSON.parse(opts.body);
      return Response.json({
        suggestions: [{ placePrediction: { text: { text: cityName } } }],
      });
    }
    bbox = new URL(url).searchParams.get("bbox");
    return Response.json({ incidents: [] });
  });
  await api.suggest("Central");
  await api.incidents();
  assert.deepEqual(query.includedRegionCodes, [country.toLowerCase()]);
  assert.deepEqual(query.locationRestriction.rectangle, {
    low: { latitude: south, longitude: west },
    high: { latitude: north, longitude: east },
  });
  assert.equal(bbox, [west, south, east, north].join(","));
});
