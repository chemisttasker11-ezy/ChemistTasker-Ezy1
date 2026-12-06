/** Isolated, network-free Playwright fixture for DashboardContentState. Does not boot the application. */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build } from "vite";
import react from "@vitejs/plugin-react";

const webRoot = fileURLToPath(new URL("../", import.meta.url));
const output = await mkdtemp(path.join(os.tmpdir(), "ct-content-state-"));
const evidence = process.env.CONTENT_STATE_EVIDENCE;
const baseline = process.env.CONTENT_STATE_BASELINE === "1";
const fixture = fileURLToPath(new URL("./fixtures/content-state/index.html", import.meta.url));
const cwdPath = "/e2e/fixtures/content-state/index.html";
const stateSelector = "[data-ct-state]";
let server, browser;

async function withCase(name, viewport, query, verify, hasTouch = false) {
  const context = await browser.newContext({ viewport, reducedMotion: "reduce", hasTouch });
  try {
    const page = await context.newPage();
    const errors = [];
    const outbound = [];
    page.on("pageerror", error => errors.push(error.message));
    await context.route("**/*", route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      outbound.push(route.request().url());
      return route.abort();
    });
    await page.goto(origin + cwdPath + "?" + new URLSearchParams(query));
    const state = page.locator(stateSelector);
    await state.waitFor();
    await page.evaluate(() => document.fonts.ready);
    if (verify) await verify(page, state, name);
    if (evidence) await page.screenshot({ path: path.join(evidence, name + ".png"), fullPage: true, animations: "disabled" });
    assert.deepEqual(errors, [], name + " page errors");
    assert.deepEqual(outbound, [], name + " outbound requests");
    console.log("PASS", name);
  } finally {
    await context.close();
  }
}

async function assertGeometry(state) {
  const metrics = await state.evaluate(element => {
    const panel = element.getBoundingClientRect();
    return {
      panel: { left: panel.left, right: panel.right, scroll: element.scrollWidth, width: element.clientWidth, viewport: innerWidth },
      items: [...element.querySelectorAll("h3,p,button")].map(item => {
        const rect = item.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(item);
        const text = range.getBoundingClientRect();
        return { tag: item.tagName, left: rect.left, right: rect.right, width: rect.width, height: rect.height,
          textLeft: text.left, textRight: text.right, textBottom: text.bottom, bottom: rect.bottom };
      }),
    };
  });
  assert.ok(metrics.panel.scroll <= metrics.panel.width + 1, "Card must not scroll horizontally");
  assert.ok(metrics.panel.left >= 0 && metrics.panel.right <= metrics.panel.viewport, "Card must stay within viewport");
  for (const item of metrics.items) {
    assert.ok(item.left >= metrics.panel.left && item.right <= metrics.panel.right, "Content must remain in card");
    assert.ok(item.textLeft >= item.left - 1 && item.textRight <= item.right + 1, item.tag + " text must not clip horizontally");
    assert.ok(item.textBottom <= item.bottom + 1, item.tag + " text must not clip vertically");
    if (item.tag === "BUTTON") assert.ok(item.width >= 44 && item.height >= 44, "44 px minimum hit area");
  }
  return metrics;
}

async function checkContrast(state) {
  const colors = await state.evaluate(element => ({
    heading: getComputedStyle(element.querySelector("h3")).color,
    copy: getComputedStyle(element.querySelector("p")).color,
    surface: getComputedStyle(element).backgroundColor,
    cta: getComputedStyle(element.querySelector("button")).color,
    ctaBackground: getComputedStyle(element.querySelector("button")).backgroundColor,
    ring: getComputedStyle(element.querySelector("button")).outlineColor,
    secondary: getComputedStyle(element.querySelectorAll("button")[1]).color,
    glyph: getComputedStyle(element.querySelector("[aria-hidden]")).color,
    glyphBackground: getComputedStyle(element.querySelector("[aria-hidden]")).backgroundColor,
  }));
  const rgba = css => css.match(/[\d.]+/g).map(Number);
  const luminance = channels => channels.slice(0, 3).reduce((sum, channel, i) => {
    const srgb = channel / 255;
    return sum + (srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i];
  }, 0);
  const contrast = (fg, bg) => {
    const [hi, low] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
    return (hi + 0.05) / (low + 0.05);
  };
  const surface = rgba(colors.surface);
  const flattenedBackground = (css) => {
    const channels = rgba(css);
    const alpha = channels[3] ?? 1;
    return surface.slice(0, 3).map((channel, i) => channels[i] * alpha + channel * (1 - alpha));
  };
  const buttonBg = flattenedBackground(colors.ctaBackground);
  for (const [name, value, min] of [
    ["heading", contrast(rgba(colors.heading), surface), 4.5],
    ["body", contrast(rgba(colors.copy), surface), 4.5],
    ["primary", contrast(rgba(colors.cta), buttonBg), 4.5],
    ["secondary", contrast(rgba(colors.secondary), surface), 4.5],
    ["tone glyph", contrast(rgba(colors.glyph), flattenedBackground(colors.glyphBackground)), 3],
    ["focus", contrast(rgba(colors.ring), surface), 3],
  ]) {
    console.log("  contrast", name, value.toFixed(2));
    assert.ok(value >= min, name + " contrast must meet " + min);
  }
}

async function verifyActions(page, state, error, long = false, name, { secondaryName, verifySecondaryFocus = false } = {}) {
  const status = state.getByRole(error ? "alert" : "status");
  assert.equal(await status.count(), 1);
  assert.equal(await status.getByRole("button").count(), 0, "Live copy should not announce the controls");
  await assertGeometry(state);
  const primary = state.getByRole("button", { name: long ? /^Clear the currently/ : error ? "Try again" : "Clear filters" });
  const secondary = state.getByRole("button", { name: secondaryName ?? (long ? /^Open the timesheets/ : "Open timesheet history") });
  assert.equal(await primary.count(), 1);
  assert.equal(await secondary.count(), 1);
  await page.keyboard.press("Tab");
  assert.equal(await primary.evaluate(button => button === document.activeElement), true);
  assert.deepEqual(await primary.evaluate(button => {
    const css = getComputedStyle(button);
    return [css.outlineStyle, css.outlineWidth, css.transitionDuration];
  }), ["solid", "2px", "0s"]);
  await checkContrast(state);
  if (evidence) await page.screenshot({ path: path.join(evidence, name + "-focus.png"), fullPage: true, animations: "disabled" });
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("output").getAttribute("data-activations"), "PRIMARY");
  await page.keyboard.press("Tab");
  assert.equal(await secondary.evaluate(button => button === document.activeElement), true);
  if (verifySecondaryFocus) {
    assert.deepEqual(await secondary.evaluate(button => {
      const css = getComputedStyle(button);
      return [css.outlineStyle, css.outlineWidth, css.transitionDuration];
    }), ["solid", "2px", "0s"]);
  }
  await page.keyboard.press("Space");
  assert.equal(await page.locator("output").getAttribute("data-activations"), "PRIMARY,SECONDARY");
  await state.evaluate(() => document.activeElement?.blur());
  await page.evaluate(() => window.scrollTo(0, 0));
}

const cases = [
  ["empty-320-light", { width: 320, height: 720 }, { compact: "" }],
  ["error-1440-dark", { width: 1440, height: 840 }, { theme: "dark", state: "error" }],
  ["empty-panel-1440-dark", { width: 1440, height: 840 }, { theme: "dark", panel: "", long: "", large: "" }],
];

let origin;
try {
  if (evidence) await mkdir(evidence, { recursive: true });
  await build({
    root: webRoot,
    configFile: false,
    plugins: [react()],
    logLevel: "error",
    build: { outDir: output, rollupOptions: { input: fixture } },
  });
  server = createServer(async (request, response) => {
    try {
      const relative = new URL(request.url, "http://127.0.0.1").pathname.slice(1);
      const file = path.resolve(output, relative);
      if (!file.startsWith(output + path.sep)) {
        response.writeHead(404).end();
        return;
      }
      const type = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" }[path.extname(file)];
      const body = await readFile(file);
      response.writeHead(200, { "Content-Type": type ?? "application/octet-stream" }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
  browser = await chromium.launch({ executablePath: process.env.CONTENT_STATE_CHROMIUM || undefined, args: ["--no-sandbox"] });
  for (const [name, viewport, options] of cases) {
    await withCase("centered-" + name, viewport, options);
    if (!baseline) {
      await withCase("inline-" + name, viewport, { ...options, treatment: "inline" },
        (page, state, caseName) => verifyActions(page, state, options.state === "error", "long" in options, caseName));
    }
  }
  if (!baseline) {
    for (const theme of ["light", "dark"]) {
      await withCase("inline-attendance-320-large-" + theme, { width: 320, height: 800 },
        { treatment: "inline", state: "error", attendance: "", large: "", theme },
        async (page, state, name) => {
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
          await verifyActions(page, state, true, false, name, { secondaryName: "Open rostered timesheets", verifySecondaryFocus: true });
          const stacked = await state.getByRole("button").evaluateAll(([retry, timesheets]) => {
            return timesheets.getBoundingClientRect().top >= retry.getBoundingClientRect().bottom;
          });
          assert.equal(stacked, true, "Separate recovery actions must remain fully visible when enlarged");
        });
    }
    await withCase("inline-touch-empty", { width: 390, height: 760 }, { treatment: "inline" },
      async (page, state) => {
        await assertGeometry(state);
        await state.getByRole("button", { name: "Clear filters" }).tap();
        assert.equal(await page.locator("output").getAttribute("data-activations"), "PRIMARY");
      }, true);
    await withCase("inline-error-withheld-action", { width: 390, height: 760 }, { treatment: "inline", state: "error", withheld: "", noCopy: "" },
      async (_page, state) => {
        const alert = state.getByRole("alert");
        assert.equal(await alert.count(), 1);
        assert.match(await alert.textContent(), /The request could not be completed\./);
        assert.equal(await state.getByRole("button").count(), 0, "Do not invent retry if the caller withholds it");
      });
    await withCase("inline-loading", { width: 390, height: 760 }, { treatment: "inline", state: "loading" },
      async (_page, state) => {
        assert.equal(await state.getAttribute("aria-busy"), "true");
        assert.equal(await state.getByRole("button").count(), 0);
      });
  }
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await rm(output, { recursive: true, force: true });
}
