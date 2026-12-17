import { lookup } from "./locations.mjs";
import { cityName } from "./location.mjs";
const startPoint = lookup("Rajwada"),
  endPoint = lookup("Vijay Nagar Square"),
  midPoint = lookup("Palasia Square"),
  detour = lookup("Bengali Square");
// Local Chromium regression fixture. No provider credentials or paid map requests.
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const server = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    DEMO_MODE: "true",
    NODE_ENV: "test",
    PORT: "31509",
    HOST: "127.0.0.1",
  },
});
try {
  await once(server.stdout, "data");
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const options = [0, 1, 2].map((id) => ({
    id,
    provider: "Google",
    live: true,
    min: 22,
    km: 6,
    fuel: 0.4,
    name: "Test trip",
    pts: [startPoint, midPoint, endPoint],
    segments: [],
    steps: [
      { text: "Head east", offset: 0 },
      { text: "Turn left", offset: 1800, maneuver: "TURN_LEFT" },
    ],
  }));
  await page.route("**/api/status", (r) =>
    r.fulfill({
      json: {
        demo: false,
        user: { name: "Test", authority: false },
        places: [],
      },
    }),
  );
  let rerouted = false,
    initial,
    hospital;
  await page.route("**/api/routes", (r) => {
    const req = r.request().postDataJSON();
    initial ??= req;
    const point = req.position?.[0] === detour[0] ? req.position : null;
    if (point) rerouted = true;
    return r.fulfill({
      json: {
        options: point
          ? options.map((o) => ({ ...o, pts: [point, o.pts.at(-1)], min: 8 }))
          : options,
        alerts: [],
      },
    });
  });
  await page.route("**/api/gps", (r) => {
    const body = r.request().postDataJSON();
    if (body.type === "hospital") hospital = body;
    return r.fulfill({
      json: {
        limit: 50,
        list: [{ name: "Test Hospital", address: "Test road" }],
      },
    });
  });
  let fail = false;
  await page.route("**/api/map?*", async (r) => {
    if (fail) return r.fulfill({ status: 502 });
    const q = new URL(r.request().url()).searchParams;
    const w = Number(q.get("width")),
      h = Number(q.get("height"));
    await new Promise((resolve) => setTimeout(resolve, 120));
    await r.fulfill({
      contentType: "image/svg+xml",
      body:
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
        w * 2 +
        '" height="' +
        h * 2 +
        '"><rect width="100%" height="100%" fill="#ace"/></svg>',
    });
  });
  const ctx = page.context();
  const move = (latitude, longitude) =>
    ctx.setGeolocation({ latitude, longitude, accuracy: 6 });
  await ctx.grantPermissions(["geolocation"]);
  await move(...startPoint);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  let phone = "",
    sent = 0,
    calls = 0;
  await page.route("**/api/sos/call", (r) => {
    assert.deepEqual(r.request().postDataJSON(), {});
    calls++;
    return r.fulfill({ json: { phone, status: "requested" } });
  });
  await page.route("**/api/contact", (r) => {
    if (r.request().method() === "POST")
      phone = r.request().postDataJSON().phone;
    return r.fulfill({ json: { phone, enabled: true } });
  });
  await page.route("**/api/sos", (r) => {
    const body = r.request().postDataJSON();
    assert.deepEqual(body, { lat: startPoint[0], lng: startPoint[1] });
    sent++;
    return r.fulfill({ json: { phone, status: "queued" } });
  });
  await page.route("**/api/suggest", (r) =>
    r.fulfill({
      json: {
        provider: "Google Maps",
        items: [r.request().postDataJSON().query + " " + cityName],
      },
    }),
  );
  await page.addInitScript(() => {
    window.lines = [];
    window.speechSynthesis.speak = (u) => window.lines.push(u.text);
  });
  for (const endpoint of ["city", "desk", "local", "ride"]) {
    await page.route("**/api/" + endpoint, (r) =>
      r.fulfill({
        json:
          endpoint === "desk"
            ? {
                prefs: { places: [], schedule: [], read: 0 },
                feed: [],
                history: [],
              }
            : endpoint === "city"
              ? { rows: [] }
              : endpoint === "ride"
                ? { id: "trip" }
                : [],
      }),
    );
  }
  await page.request.post("http://127.0.0.1:31509/api/login", {
    data: { role: "commuter" },
  });
  await page.goto("http://127.0.0.1:31509/");
  await click("Route planner");
  await page.waitForFunction(
    () =>
      document.querySelector('[aria-label="Starting point"]')?.value ===
      "Current location",
  );
  await page.locator(".map image").waitFor();
  assert.equal(await page.getByLabel("Destination").inputValue(), "");
  await click("Account");
  await page.getByLabel("Emergency contact").fill("+12025550123");
  await click("Save contact");
  await page.getByText("Emergency contact saved.").waitFor();
  await click("Close");
  await click("SOS");
  await page.getByText(/SMS queued/).waitFor();
  assert.equal(sent, 1);
  await page.getByText(/Call requested/).waitFor();
  assert.equal(calls, 1);
  assert.equal(phone, "+12025550123");
  await page.getByText("Test Hospital").waitFor();
  assert.equal(hospital.lat, startPoint[0]);
  assert(
    (await page.locator(".sosDraft").innerText()).includes(
      startPoint.join(","),
    ),
  );
  await click("Close");
  await page.getByLabel("Destination").fill("Vijay Nagar Square");
  await page.getByRole("option").click();
  assert.equal(
    await page.getByLabel("Destination").inputValue(),
    "Vijay Nagar Square " + cityName,
  );
  await click("Find routes");
  await page.getByText("Route options").waitFor();
  assert.deepEqual(initial.position, startPoint);
  const check = async () => {
    await page.waitForFunction(
      () =>
        document.querySelector(".map image") &&
        !document.querySelector(".mapError") &&
        !document.querySelector('.map[aria-busy="true"]'),
    );
    const [w, h, boxW, boxH] = await page.locator(".map").evaluate((el) => {
      const box = el.querySelector("svg.city").viewBox.baseVal;
      return [el.clientWidth, el.clientHeight, box.width, box.height];
    });
    console.log("panel", w, h, "map", boxW, boxH);
    assert(
      Math.abs(w / h - boxW / boxH) < 0.015,
      "Map must fill the resized panel",
    );
    assert(Math.max(boxW, boxH) <= 640);
  };
  await check();
  const session = await page.context().newCDPSession(page);
  const { windowId } = await session.send("Browser.getWindowForTarget");
  for (const windowState of ["minimized", "normal", "maximized", "normal"]) {
    await session.send("Browser.setWindowBounds", {
      windowId,
      bounds: { windowState },
    });
    const { bounds } = await session.send("Browser.getWindowBounds", {
      windowId,
    });
    console.log("Chrome window", bounds.windowState);
  }
  await check();
  for (const [width, height] of [
    [950, 940],
    [390, 844],
    [1920, 1080],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => {
      const m = document.querySelector(".map"),
        v = m.querySelector(".city").viewBox.baseVal;
      return (
        Math.abs(m.clientWidth / m.clientHeight - v.width / v.height) < 0.015
      );
    });
    await check();
  }
  await page.locator(".map").evaluate((el) => (el.style.display = "none"));
  await page.waitForFunction(() => !document.querySelector(".map").clientWidth);
  await page.locator(".map").evaluate((el) => (el.style.display = ""));
  await check();
  const zoom = page.getByRole("button", { name: "Zoom in" });
  const prev = await page.locator(".map image").getAttribute("href");
  await zoom.click();
  assert((await page.locator(".map image").count()) >= 1);
  await page.waitForFunction(
    (url) => document.querySelector(".map image")?.getAttribute("href") !== url,
    prev,
  );
  await check();
  fail = true;
  await zoom.click();
  await page.getByRole("button", { name: "Retry map" }).waitFor();
  fail = false;
  await page.getByRole("button", { name: "Retry map" }).click();
  await check();
  await page.getByRole("button", { name: "Fit map" }).click();
  await page.waitForFunction(
    (url) => document.querySelector(".map image")?.getAttribute("href") === url,
    prev,
  );
  await check();
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Start trip");
  await page.getByText("Turn left", { exact: true }).waitFor();
  await page.locator('[aria-label="Trip position"]').waitFor();
  await page.locator('[aria-label="Travel direction"]').waitFor();
  await page.waitForFunction(() =>
    window.lines.some((line) => line.includes("Turn left")),
  );
  await click("Share trip");
  await click("Create live link");
  const link = await page.getByLabel("Live trip link").inputValue();
  const viewer = await browser.newPage();
  await viewer.goto(link);
  await viewer
    .getByText("Open location in Google Maps", { exact: false })
    .waitFor({ timeout: 5000 });
  await click("Stop sharing");
  await page.getByText("Sharing stopped").waitFor();
  await viewer.reload();
  await viewer.getByText(/this link has expired/).waitFor({ timeout: 5000 });
  await viewer.close();
  await click("Share trip");
  await click("Mute directions");
  await click("Overview");
  await click("Recenter");
  await move(...midPoint);
  await page.waitForFunction(
    () => document.querySelector("progress").value > 0.4,
  );
  await move(...detour);
  await page.getByText("8 min", { exact: true }).waitFor();
  assert(rerouted);
  await move(...endPoint);
  await page.getByText("You’ve arrived").waitFor();
  await click("Done");
  await ctx.clearPermissions();
  await ctx.grantPermissions([]);
  await click("Start trip");
  await page.getByText("Retry GPS").waitFor();
  await click("Directions");
  await page.getByRole("list").getByText("Head east").waitFor();
  await click("End trip");
  await page.getByText("Plan your trip").waitFor();
  await page.reload();
  await click("Open menu");
  await click("Route planner");
  await page.getByText(/Location unavailable/).waitFor();
  await page.getByLabel("Starting point").fill("Rajwada");
  await page.getByRole("option").waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  assert.equal(
    await page.getByLabel("Starting point").inputValue(),
    "Rajwada " + cityName,
  );
  await page.getByLabel("Destination").fill("Vijay Nagar Square");
  await click("Find routes");
  await page.getByText("Route options").waitFor();
  await click("SOS");
  await page.getByText("Retry GPS").waitFor();
  assert((await page.locator(".sosDraft").innerText()).includes("I need help"));
  assert.equal(sent, 1);
  await page.getByText(/Call requested/).waitFor();
  assert.equal(calls, 2);
  console.log("Contact, autocomplete, voice, direction, SOS and GPS passed");
  assert.deepEqual(errors, []);
} finally {
  server.kill();
  await browser.close();
}
