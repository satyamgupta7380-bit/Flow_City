// Uses live providers and a localhost Supabase fixture. No user credentials or production writes.
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { center, cityName, inside, zoomLevel } from "./location.mjs";
import { master, defaultPair } from "./locations.mjs";
const auth = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  res.setHeader("Content-Type", "application/json");
  const email = JSON.parse(body || "{}").email;
  const role = email?.split("@")[0];
  res.end(
    JSON.stringify(
      role
        ? {
            access_token: "fixture",
            expires_in: 3600,
            refresh_token: "fixture",
            user: { id: role, email, app_metadata: { portal: role } },
          }
        : req.url.includes("authorities") && req.url.includes("eq.authority")
          ? [{ user_id: "authority" }]
          : [],
    ),
  );
});
auth.listen(0, "127.0.0.1");
await once(auth, "listening");
const url = "http://127.0.0.1:31534";
const server = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: "31534",
    NODE_ENV: "test",
    DEMO_MODE: "false",
    SUPABASE_URL: "http://127.0.0.1:" + auth.address().port,
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
    TWILIO_AUTH_TOKEN: "",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const errors = [];
let browser;
try {
  await once(server.stdout, "data");
  browser = await chromium.launch({ channel: "chrome" });
  for (const role of ["customer", "authority"]) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 940 },
      permissions: [],
    });
    page.setDefaultTimeout(30000);
    const client = page.request;
    const login = await client.post(url + "/api/login", {
      data: { role, email: role + "@example.com", password: "fixture" },
    });
    assert.equal(login.status(), 200);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (e) => {
      if (e.type() === "error" || e.type() === "warning")
        errors.push(e.text().slice(0, 160));
    });
    page.on("response", (r) => {
      if (r.status() >= 400)
        console.log("HTTP", r.status(), new URL(r.url()).pathname);
    });
    await page.goto(url);
    const map = page.locator(".cityCanvas .map");
    await map.locator("image[opacity='1']").first().waitFor();
    const href = async () =>
      new URL(
        await map.locator("image[opacity='1']").first().getAttribute("href"),
        url,
      ).searchParams;
    const assertHome = async () => {
      const params = await href();
      assert.equal(+params.get("z"), zoomLevel);
      assert(
        Math.abs(+params.get("lat") - center[0]) < 1e-7 &&
          Math.abs(+params.get("lng") - center[1]) < 1e-7,
      );
    };
    await assertHome();
    assert.equal(
      await map.locator("[data-junction]").count(),
      master.junctions.length,
    );
    const city = await (await client.get(url + "/api/city")).json();
    assert(city.rows.length && city.rows.every((r) => inside(r.point)));
    console.log(role, city.rows.length, "live corridors", await page.title());
    await map.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({
      path: "previews/" + role + "-city.jpg",
      quality: 84,
    });
    if (role === "customer") {
      const box = await map.boundingBox();
      await page.mouse.move(
        box.x + box.width * 0.55,
        box.y + box.height * 0.52,
      );
      await page.mouse.down();
      await page.mouse.move(
        box.x + box.width * 0.32,
        box.y + box.height * 0.58,
        { steps: 6 },
      );
      await page.mouse.up();
      await page.waitForFunction(
        (lng) =>
          Math.abs(
            +new URL(
              document
                .querySelector(".cityCanvas image[opacity='1']")
                .getAttribute("href"),
              location.href,
            ).searchParams.get("lng") - lng,
          ) > 0.0001,
        center[1],
      );
      await map
        .getByRole("button", { name: "Recenter to " + cityName })
        .click();
      await page.waitForFunction(
        (lng) =>
          Math.abs(
            +new URL(
              document
                .querySelector(".cityCanvas image[opacity='1']")
                .getAttribute("href"),
              location.href,
            ).searchParams.get("lng") - lng,
          ) < 0.0001,
        center[1],
      );
      await assertHome();
      const post = async (path, data) => {
        const r = await client.post(url + "/api/" + path, { data });
        assert.equal(r.status(), 200, path);
        return r.json();
      };
      const { items } = await post("suggest", { query: "Vijay Nag" });
      assert(items.some((s) => s.includes(cityName)));
      const route = await post("routes", {
        from: defaultPair[0],
        to: defaultPair[1],
      });
      assert(
        route.options.every(
          (r) => r.live && inside(r.pts[0]) && inside(r.pts.at(-1)),
        ),
      );
      const list = await post("local", { type: "hospital", point: center });
      assert(list.some((r) => r.name === "MY Hospital"));
      console.log(
        items[0],
        route.options[0].provider,
        route.options[0].min,
        "min",
        list.length,
        "hospitals",
      );
    } else {
      const cams = await (
        await client.get(url + "/api/admin/vehicle-detection/cameras")
      ).json();
      assert(
        cams.length === master.corridors.length &&
          cams.every((c) => inside([c.lat, c.lng])),
      );
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  auth.close();
  server.kill();
}
