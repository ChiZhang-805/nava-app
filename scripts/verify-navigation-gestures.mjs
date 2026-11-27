import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { createServer } from "vite";
import { applyProjectPublicEnv } from "./project-env.mjs";

applyProjectPublicEnv(process.cwd());

const output = "Q:/NAVA-Workspace/NAVA-App/Build/TestRuns/App-Checks/navigation-gestures";
await mkdir(output, { recursive: true });
const report = { passed: false, checks: [], errors: [] };
const server = await createServer({ server: { host: "127.0.0.1", port: 0 }, logLevel: "silent" });
await server.listen();
const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "no-preference" });
  await context.addInitScript(() => {
    sessionStorage.setItem("nava.review.demo.auth.v1", "signed-in");
    localStorage.setItem("nava.onboarding.v3.00000000-0000-4000-8000-000000000001", JSON.stringify({ completed: true, version: 3, answers: {} }));
  });
  await context.route("**/*.supabase.co/**", (route) => route.fulfill({ json: [] }));
  const page = await context.newPage();
  page.on("pageerror", (error) => report.errors.push(error.message));
  await page.goto(`${server.resolvedUrls.local[0]}?demo=1#tab=today`, { waitUntil: "networkidle" });
  if (await page.locator(".launch-sequence").isVisible()) await page.locator(".launch-sequence").click();

  const home = page.locator('.bottom-nav [data-tab="today"]');
  const growth = page.locator('.bottom-nav [data-tab="trends"]');
  const homeBox = await home.boundingBox();
  const growthBox = await growth.boundingBox();
  assert.ok(homeBox && growthBox, "dock buttons must have geometry");
  await page.mouse.move(homeBox.x + homeBox.width / 2, homeBox.y + homeBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(growthBox.x + growthBox.width / 2, growthBox.y + growthBox.height / 2, { steps: 8 });
  await expect(page.locator('.bottom-nav [data-tab="trends"]')).toHaveClass(/scrub-target/);
  const liquid = await page.locator(".nav-liquid-indicator").evaluate((element) => {
    const style = getComputedStyle(element);
    return { opacity: Number(style.opacity), width: element.getBoundingClientRect().width, blur: style.backdropFilter || style.webkitBackdropFilter };
  });
  assert.ok(liquid.opacity > 0.8, "liquid selector must be visible during scrub");
  assert.ok(liquid.width >= 44, "liquid selector must preserve a touch-sized target");
  assert.match(liquid.blur, /blur\(/, "liquid selector must use a backdrop lens");
  await page.screenshot({ path: `${output}/dock-liquid-scrub.png` });
  await page.mouse.up();
  await expect(page).toHaveURL(/#tab=trends$/);
  report.checks.push("dock scrub commits the highlighted tab");

  const zone = page.locator(".edge-back-gesture-zone");
  await expect(zone).toBeVisible();
  const zoneBox = await zone.boundingBox();
  assert.ok(zoneBox, "edge-back zone must have geometry");
  const startY = zoneBox.y + Math.min(zoneBox.height * 0.45, 360);
  await page.mouse.move(3, startY);
  await page.mouse.down();
  await page.mouse.move(122, startY + 4, { steps: 8 });
  await expect(page.locator(".phone-frame")).toHaveClass(/is-edge-back-dragging/);
  await page.waitForTimeout(160);
  const backAffordanceOpacity = Number(await page.locator(".edge-back-affordance").evaluate((element) => getComputedStyle(element).opacity));
  assert.ok(backAffordanceOpacity > 0.35, "edge-back affordance must follow gesture progress");
  await page.screenshot({ path: `${output}/edge-back-progress.png` });
  await page.mouse.up();
  await expect(page).toHaveURL(/#tab=today$/, { timeout: 3000 });
  report.checks.push("left-edge swipe returns through in-app history");

  const activeLabel = await page.locator('.bottom-nav [data-tab="today"]').getAttribute("aria-current");
  assert.equal(activeLabel, "page", "click/keyboard semantics remain active");
  report.checks.push("accessible selected-tab semantics remain intact");
  assert.deepEqual(report.errors, []);
  report.passed = true;
  await context.close();
} catch (error) {
  report.errors.push(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
} finally {
  await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2));
  await browser.close();
  await server.close();
  console.log(JSON.stringify(report));
}

