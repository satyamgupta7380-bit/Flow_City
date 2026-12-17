import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { once } from "node:events";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const server = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    NODE_ENV: "test",
    DEMO_MODE: "true",
    HOST: "127.0.0.1",
    PORT: "31492",
  },
});
try {
  await once(server.stdout, "data");
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(7000);
  await page.route("**/api/status", (route) =>
    route.fulfill({ json: { demo: false, places: [] } }),
  );
  await page.route("**/api/signup", (route) =>
    route.fulfill({
      status: 201,
      json: {
        role: route.request().postDataJSON().role,
        name: "tester@example.com",
        authority: false,
      },
    }),
  );
  await page.goto("http://127.0.0.1:31492/#/customer/login");
  await page.getByText("Customer login").waitFor();
  async function capture(name) {
    if (!process.env.FLOW_PREVIEW) return;
    await page.waitForTimeout(600);
    await page.screenshot({ path: "dist/" + name + ".jpg", quality: 82 });
  }
  await capture("login");
  if (process.env.FLOW_PREVIEW) {
    await page.getByRole("link", { name: "Authority", exact: true }).click();
    await capture("stafflogin");
    await page.setViewportSize({ width: 390, height: 844 });
    await capture("loginmobile");
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole("link", { name: "Customer", exact: true }).click();
  }
  await page.route("**/api/email-link", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  for (const link of ["Forgot password?"]) {
    await page.getByRole("link", { name: link }).click();
    await page
      .getByRole("heading", {
        name: link === "Resend verification" ? link : "Reset password",
      })
      .waitFor();
    await page.fill('[name="email"]', "tester@example.com");
    await page.locator("form .primary").click();
    await page.getByText("Check your inbox", { exact: true }).waitFor();
    await page.getByText("Back to login").click();
    await page.getByText("Customer login").waitFor();
  }
  await page.goto("about:blank");
  await page.goto(
    "http://127.0.0.1:31492/#access_token=test&refresh_token=mock&type=signup",
  );
  await page.getByText("Set a new password").waitFor();
  assert(!page.url().includes("access_token"));
  await page.getByText("Back to login").click();
  await page.getByText("Customer login").waitFor();
  await page.screenshot({ path: tmpdir() + "/flow-login.png" });
  await page.route("**/api/traffic-preview", (r) =>
    r.fulfill({
      json: {
        rows: [{ zone: "Test", min: 12, score: 20, next: 25 }],
        reviews: [],
        time: Date.now(),
      },
    }),
  );
  await page.route("**/api/routes", (r) =>
    r.fulfill({ status: 503, json: { error: "Test offline" } }),
  );
  for (const path of ["city", "desk", "local"])
    await page.route("**/api/" + path, (r) =>
      r.fulfill({
        json:
          path === "desk"
            ? {
                prefs: { places: [], schedule: [], read: 0 },
                feed: [],
                history: [],
              }
            : path === "city"
              ? { rows: [] }
              : [],
      }),
    );
  for (const role of ["customer", "authority"]) {
    if (role === "authority") {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("link", { name: "Authority" }).click();
      await page.getByText("Authority login").waitFor();
    }
    await page.getByRole("link", { name: "Sign up" }).click();
    if (role === "authority")
      await page.fill('[name="department"]', "City Traffic");
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await page.fill('[name="name"]', "Test Applicant");
    await page.fill('[name="email"]', "applicant@example.com");
    await page.fill('[name="password"]', "Example-Password1");
    await page.fill('[name="confirm"]', "Different-Password2");
    await page.locator("form .primary").click();
    await page.getByText("Passwords do not match.").waitFor();
    await page.fill('[name="confirm"]', "Example-Password1");
    const request = page.waitForRequest("**/api/signup");
    await page.locator("form .primary").click();
    assert.equal((await request).postDataJSON().role, role);
    if (role === "authority") {
      await page.getByText(/Read-only dashboard/).waitFor();
      assert.equal(await page.locator("select").count(), 0);
    } else {
      await page.getByText("Where are you headed today?").waitFor();
      await page.goto("about:blank");
      await page.goto("http://127.0.0.1:31492/#/customer/login");
    }
  }
  await page.unrouteAll();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("about:blank");
  await page.goto("http://127.0.0.1:31492");
  const click = (s) => page.getByRole("button", { name: s }).first().click();
  const visit = async () => {
    const pages = page.locator(".railLinks button");
    await pages.first().waitFor();
    for (let i = 0; i < (await pages.count()); i++) {
      const item = pages.nth(i);
      console.log("Checking", await item.innerText());
      await item.click();
      await page.waitForTimeout(120);
      assert.deepEqual(errors, []);
      assert(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
    }
  };
  await page.locator(".hero").waitFor();
  await capture("home");
  if (process.env.FLOW_PREVIEW) {
    await page.setViewportSize({ width: 390, height: 844 });
    await capture("mobile");
    await page.setViewportSize({ width: 1366, height: 768 });
  }
  await visit();
  await click("Route planner");
  await page.getByText("Fastest", { exact: true }).waitFor();
  await page.screenshot({ path: tmpdir() + "/flowcity.png" });
  console.log(tmpdir());
  await capture("plan");
  await click("Eco-friendly");
  await click("AI forecast");
  await page.locator("meter").first().waitFor();
  await click("Close");
  await click("Refresh");
  await page.getByText(/Traffic changed/).waitFor();
  await click("SOS");
  await click("Close");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: tmpdir() + "/flowmobile.png", fullPage: true });
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await click("Profile menu");
  await click("Switch to authority");

  await page.locator("select").first().selectOption("Reviewed");
  await page.waitForFunction(
    () => document.querySelector("select").value === "Reviewed",
  );
  assert.deepEqual(errors, []);
  await page.setViewportSize({ width: 1366, height: 768 });
  await capture("ops");
  if (process.env.FLOW_PREVIEW) {
    await click("Change theme");
    await capture("night");
    await click("Change theme");
  }
  await visit();
  await click("Team inbox");
  await page.getByLabel("Custom team").fill("Central patrol");
  await click("Follow custom team");
  await page.getByLabel("Unfollow Central patrol").waitFor();
  await click("Add number for Central patrol");
  await page.getByLabel("Duty phone").fill("+12025550123");
  await click("Save number");
  await page.getByText(/•••• 0123/).waitFor();
  await click("Edit number for Central patrol");
  await page.getByLabel("New duty phone").fill("+12025550124");
  await click("Save number");
  await page.getByText(/•••• 0124/).waitFor();
  await click("Remove number for Central patrol");
  await click("Confirm removal");
  await page.getByLabel("Add number for Central patrol").waitFor();
  await click("Incident management");
  await page.getByRole("combobox", { name: "Priority" }).selectOption("Urgent");
  await page.getByLabel("Assigned team").fill("Central patrol");
  await page.getByLabel("Internal note").fill("Junction inspection scheduled");
  await click("Save case update");
  await page
    .locator(".caseLog")
    .getByText("Junction inspection scheduled")
    .waitFor();
  await click("Team inbox");
  await page.getByRole("button", { name: "Acknowledge", exact: true }).click();
  await page.getByText(/Acknowledged by City Authority/).waitFor();
  await click("Open case");
  await page.getByLabel("Search incidents").fill("Central patrol");
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await page.getByRole("button", { name: "Resolve", exact: true }).click();
  await page.getByText("No case selected").waitFor();
  await click("Closed");
  await page
    .locator(".caseLog")
    .getByText(/Resolved · Urgent/)
    .waitFor();
  assert.deepEqual(errors, []);
  console.log("UI and incident lifecycle passed");
} finally {
  server.kill();
  await browser.close();
}
