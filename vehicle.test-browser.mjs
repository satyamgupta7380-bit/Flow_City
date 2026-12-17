import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
const url = "http://127.0.0.1:31521";
const browser = await chromium.launch({ channel: "chrome" });
const server = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    DEMO_MODE: "true",
    NODE_ENV: "test",
    PORT: "31521",
    HOST: "127.0.0.1",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
try {
  await once(server.stdout, "data");
  const page = await browser.newPage({
    viewport: { width: 1440, height: 920 },
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type()))
      errors.push(m.text().slice(0, 180));
  });
  const login = (role) =>
    page.request.post(url + "/api/login", { data: { role } });
  await login("commuter");
  await page.goto(url);
  await page.locator(".hero").waitFor();
  assert.equal(
    await page.getByText("Vehicle Detection", { exact: true }).count(),
    0,
  );
  await login("authority");
  await page.reload();
  const open = () =>
    page
      .locator(".railLinks")
      .getByText("Vehicle Detection", { exact: true })
      .click();
  await open();
  await page.getByText(/YOLO · cpu · Connected/i).waitFor();
  const file = page.locator("input[type=file]");
  await file.setInputFiles("README.md");
  await page.getByText(/Choose MP4/).waitFor();
  await file.setInputFiles("vehicle-data/traffic.mp4");
  await page.getByLabel("Junction / road segment").selectOption("R1");
  await page
    .getByRole("button", { name: "Analyse video", exact: true })
    .click();
  await page.locator(".vdProgress").first().waitFor();
  await page.locator(".vdResult").waitFor({ timeout: 180000 });
  await page.waitForFunction(
    () => document.querySelector(".vdResult img")?.naturalWidth > 0,
  );
  await page.locator(".vdChart svg").first().waitFor();
  await page.locator(".vdResult").scrollIntoViewIfNeeded();
  await page.waitForTimeout(1000);
  console.log(await page.locator(".vdResult").innerText());
  await page.screenshot({
    path: "previews/authority/vehicles.jpg",
    quality: 88,
  });
  await page.getByLabel("Next frame").click();
  await page.reload();
  await open();
  await page.locator(".vdResult").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.locator(".vdResult").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "previews/authority/vehicles-mobile.jpg" });
  await page.getByRole("button", { name: "Live CCTV", exact: true }).click();
  await page.getByText(/No live CCTV connected/).waitFor();
  assert.equal(await page.locator(".vdResult").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Browser vehicle test passed");
} finally {
  server.kill();
  await browser.close();
}
