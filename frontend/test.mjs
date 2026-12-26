// Runs against a local monitor. Responses are faked in the browser, so real
// history, settings and alerts stay untouched. Pass flow, sizes or modes to
// run one part; the parts are independent, so they can run at the same time.
import { chromium } from "playwright";
import assert from "node:assert/strict";

const url = process.env.SENTINEL_URL || "http://127.0.0.1:8000";
const browser = await chromium.launch({ channel: process.env.CI ? undefined : "chrome", args: ["--enable-unsafe-swiftshader"] });
const names = ["Teams", "Outlook", "Microsoft 365", "Entra ID", "SharePoint", "OneDrive", "Azure Portal", "Admin Center", "Power BI", "Defender"];
const now = Math.floor(Date.now() / 1000), errors = [], posts = [];
let failing = "", incidents = [], simulation = {}, broken = false;
const status = () => ({
  items: names.map((name, n) => {
    const state = name === failing ? "Down" : "Up";
    const series = Array.from({ length: 60 }, (_, i) => [now - (59 - i) * 60, 100 + n * 20 + i, "Up"]);
    series.splice(30, 0, [now - 9000, null, "Gap", now - 1800]);
    series[60] = [now, state === "Down" ? null : 150, state];
    return { name, state, ms: series[60][1], t: Math.floor(Date.now() / 1000), detail: state === "Down" ? "HTTP 503" : "HTTP 200", url: "https://example.com", series, uptime: 99.5, heat: Array(48).fill("Up"), avg: 150, p95: 200, p99: 240 };
  }),
  simulation, incidents, tenant: null, lastReports: {}, regions: {},
  settings: { threshold: 3000, cooldown: 5, quietStart: 0, quietEnd: 0, native: false, muted: [] },
});
async function open(options = {}, before) {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, ...options });
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/api/events", (r) => r.fulfill({ contentType: "text/event-stream", body: "" }));
  await p.route("**/api/status*", (r) => (broken ? r.abort() : r.fulfill({ json: status() })));
  await p.route("**/api/regional*", (r) => r.fulfill({ json: { id: "test", t: now, readings: { India: { city: "Mumbai", code: 302, ms: 128 }, USA: { city: "Boston", code: 503, ms: 193 } } } }));
  await p.route("**/api/{check,settings,simulate}*", (r) => { posts.push(r.request().url().split("/api/")[1]); return r.fulfill({ json: null }); });
  await p.route("**/api/incidents/*/checks", (r) => r.fulfill({ json: ["Up", "Down", "Up"].map((state, i) => ({ t: now - 180 + i * 60, samples: { Teams: { state, ms: 100, detail: state === "Up" ? "HTTP 200" : "HTTP 503" } } })) }));
  if (before) await p.addInitScript(before);
  await p.goto(url);
  await p.locator(".services button").first().waitFor();
  return p;
}
const heading = (p, text) => p.getByRole("heading", { level: 1, name: text }).waitFor();
const part = (name) => !process.argv[2] || process.argv[2] === name;
const go = (p, name) => p.locator("nav button", { hasText: name }).click();
try {
 if (part("flow")) {
  const p = await open();
  await p.locator(".world[data-ready]").waitFor();
  await heading(p, "All 10 services are reachable");
  assert.equal(await p.locator(".services button").count(), 10);
  assert.equal(await p.locator(".pins button").count(), 10);

  // Service details, by keyboard: follows the satellite and returns
  await p.locator(".services button").first().press("Enter");
  await p.locator(".panel .chart path").waitFor();
  await p.locator(".panel input[type=checkbox]").click();
  await p.locator(".stage[data-following=Teams]").waitFor();
  await p.getByRole("button", { name: "Outlook", exact: true }).click();
  await p.locator(".stage[data-following=Outlook]").waitFor();
  await p.keyboard.press("Escape");
  await p.locator(".services button").first().waitFor();
  assert.equal(await p.locator(".stage[data-following]").count(), 0);
  // Satellites are clickable where they are drawn
  await p.locator(".pins button:not([data-hidden])").first().dispatchEvent("click");
  await p.locator(".stage[data-following]").waitFor();
  await p.getByRole("button", { name: "All services" }).click();
  assert(posts.includes("settings"));

  // Looking back
  await go(p, "Analytics");
  const slider = p.getByRole("slider", { name: "Look back through checks" });
  await slider.press("ArrowLeft");
  assert.notEqual(await slider.getAttribute("aria-valuetext"), "Live");
  let gap = false;
  for (let i = 0; i < 40 && !gap; i++) {
    await slider.press("ArrowLeft");
    gap = (await slider.getAttribute("aria-valuetext")).startsWith("Off for");
  }
  assert(gap, "The gap in monitoring is not shown");
  await p.getByRole("button", { name: "Go live" }).click();
  assert.equal(await slider.getAttribute("aria-valuetext"), "Live");

  // Countries
  await go(p, "Regions");
  await p.locator(".countries button", { hasText: "USA" }).click();
  await p.locator(".versus").getByText("Server error, HTTP 503").waitFor();

  // Settings and simulation
  await p.getByRole("button", { name: "Settings" }).click();
  await p.getByRole("button", { name: "Save settings" }).click();
  await p.locator(".dialog").waitFor({ state: "hidden" });
  await p.getByRole("button", { name: "Simulate outage" }).click();
  simulation = { Outlook: "Down" };
  await p.getByRole("button", { name: "Start simulation" }).click();
  await heading(p, "Outlook is down");
  // Its satellite falls to Earth, then returns to orbit
  const craft = p.locator(".pins [data-service=Outlook]");
  await craft.and(p.locator("[data-grounded]")).waitFor({ state: "attached", timeout: 15000 });
  simulation = {};
  await p.getByRole("button", { name: "End simulation" }).click();
  await heading(p, "All 10 services are reachable");

  await craft.and(p.locator(":not([data-grounded])")).waitFor({ state: "attached" });

  // A real failure, its replay, then recovery
  failing = "Teams";
  incidents = [{ id: 1, name: "Teams", state: "Down", start: now - 90, end: null, detail: "HTTP 503" }];
  await p.getByRole("button", { name: "Check now" }).click();
  await heading(p, "Teams is down");
  await go(p, "Incidents");
  await p.getByRole("button", { name: "Replay Teams checks" }).click();
  await p.getByRole("slider", { name: "Recorded check" }).press("ArrowRight");
  await p.locator(".replay [role=status]").getByText("HTTP 503").waitFor();
  await p.keyboard.press("Escape");
  failing = "";
  incidents[0].end = now;
  await p.getByRole("button", { name: "Check now" }).click();
  await heading(p, "Teams is reachable again");
  broken = true;
  await p.getByRole("button", { name: "Check now" }).click();
  await heading(p, "Monitor disconnected");
  broken = false;
  incidents = [];

  await p.getByRole("button", { name: "Light theme" }).click();
  await p.locator("html[data-theme=light]").waitFor({ state: "attached" });

  await p.close();
 }
 if (part("sizes")) {
  const p = await open();
  // Nothing overflows at any size
  for (const width of [1440, 1180, 820, 390, 340]) {
    await p.setViewportSize({ width, height: 844 });
    for (const name of ["Analytics", "Regions", "Incidents", "Overview"]) {
      await go(p, name);
      await p.waitForTimeout(400);
      const wide = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert(wide <= 0, `${name} overflows by ${wide}px at ${width}px`);
      assert.equal(await p.locator("nav [aria-current=page]").innerText(), name);
      assert((await p.locator("nav button").first().boundingBox()).height >= 44);
    }
  }
  await p.close();
 }
 if (part("modes")) {
  // Reduced motion, and no WebGL
  const calm = await open({ reducedMotion: "reduce" });
  await calm.locator(".world[data-ready]").waitFor();
  await go(calm, "Analytics");
  await calm.close();
  const flat = await open({}, () => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type.startsWith("webgl") ? null : get.call(this, type, ...rest); };
  });
  await flat.locator("html[data-flat]").waitFor({ state: "attached" });
  await flat.locator(".services button").first().click();
  await flat.locator(".panel .chart").waitFor();
 }
  assert.deepEqual(errors, []);
  console.log("PASS");
} finally {
  await browser.close();
}
