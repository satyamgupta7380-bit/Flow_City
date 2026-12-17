import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
const url = "http://127.0.0.1:31512";
const browser = await chromium.launch({ channel: "chrome" });
const server = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    DEMO_MODE: "true",
    NODE_ENV: "test",
    PORT: "31512",
    HOST: "127.0.0.1",
  },
});
try {
  await once(server.stdout, "data");
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.request.post(url + "/api/login", { data: { role: "authority" } });
  await page.goto(url);
  await page.locator(".command .cityCanvas").waitFor();
  const btn = (name) => page.getByRole("button", { name, exact: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 920 });
    const links = page.locator(".railLinks button");
    assert.equal(await links.count(), 13);
    for (let i = 0; i < 13; i++) {
      if (width === 390) await btn("Open menu").click();
      const link = links.nth(i);
      const name = await link.innerText();
      await link.click();
      await page.waitForTimeout(235);
      if (i === 5 || i === 8) {
        await page.locator('[name="area"]').fill("Vijay Nagar Square");
        await page
          .locator('[name="detail"]')
          .fill(
            i === 5
              ? "Use the parallel road during resurfacing."
              : "Allow extra time near the metro station.",
          );
        await page
          .locator(".noticePreview")
          .getByText(/Vijay Nagar Square/)
          .waitFor();
      }
      if (i === 1 || i === 2) {
        await page.locator(".roadList button").nth(1).click();
        assert.equal(
          await page
            .locator(".roadList button")
            .nth(1)
            .getAttribute("aria-pressed"),
          "true",
        );
      }
      if (i === 9) {
        await btn("30d").click();
        await page.waitForFunction(
          () => document.querySelectorAll(".opsTrends .bars>div").length > 20,
        );
        await btn("7d").click();
        await page.waitForFunction(
          () => document.querySelectorAll(".opsTrends .bars>div").length === 7,
        );
        await page.locator(".opsTrends .bars").waitFor();
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      if (process.env.FLOW_PREVIEW)
        await page.screenshot({
          path: "previews/authority/" + width + "-" + i + ".jpg",
          quality: 85,
        });
      const excess = await page.evaluate(
        () => document.body.scrollWidth - innerWidth,
      );
      console.log(width, name, excess);
      if (excess > 0) errors.push(name + " overflow " + excess);
    }
  }
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search authority sections").fill("heatmap");
  await page.keyboard.press("Enter");
  await page.locator('.command[data-section="Congestion heatmap"]').waitFor();
  assert.deepEqual(errors, []);
} finally {
  server.kill();
  await browser.close();
}
