// Takes the handbook screenshots (handbook/img/screens/*.png) from the UI running
// in a browser with built-in sample data (no mixer needed).
// Started by scripts/handbook-screens.sh, which also runs the dev server.
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const BASE = process.env.FLOW8_UI ?? "http://localhost:1420";
const OUT = new URL("./img/screens/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome-stable" });

async function page(query, width, height, scale = 2) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale });
  const p = await context.newPage();
  await p.goto(`${BASE}/${query.replace("?", "?lang=en&")}`);
  await p.waitForSelector(".strip, .mini, .pairing-card");
  await p.waitForTimeout(2200); // entrance animations, meters, unfold
  return p;
}
const shot = async (p, selector, name, nth = 0) => {
  await p.locator(selector).nth(nth).screenshot({ path: `${OUT}${name}.png` });
  console.log("✔", name);
};

// Whole window
let p = await page("?live", 2300, 1150, 1);
await p.screenshot({ path: `${OUT}main-window.png` });
console.log("✔ main-window");
await p.context().close();

// Single strips, top bar and side panels at full detail
p = await page("?live", 3840, 1450);
await shot(p, ".topbar", "top-bar");
await shot(p, ".strip-input", "strip-input", 0);
await shot(p, ".strip-input", "strip-usb", 6);
await shot(p, ".strip-fx", "strip-fx", 1);
await shot(p, ".strip-bus", "strip-monitor", 0);
await shot(p, ".strip-bus", "strip-main", 2);
await shot(p, ".strip-input .block-pre", "block-input", 0);
await shot(p, ".strip-input .block-eq", "block-eq", 0);
await shot(p, ".strip-input .block-sends", "block-sends", 0);
await shot(p, ".strip-input .block-fader", "block-fader", 0);
await shot(p, ".side .panel", "panel-snapshots", 0);
await shot(p, ".side .panel", "panel-routing", 1);
await p.context().close();

// Unfolded detail views
for (const [query, name] of [["input:0", "detail-input"], ["bus:0", "detail-main"], ["bus:1", "detail-monitor"], ["fx:0", "detail-fx1"], ["fx:1", "detail-fx2"]]) {
  p = await page(`?live&open=${query}`, 2300, 1250);
  await shot(p, ".insp", name);
  if (name === "detail-input") await shot(p, ".insp .eqed", "eq-editor");
  if (name === "detail-main") await shot(p, ".insp .insp-geq", "geq-sliders");
  if (name === "detail-fx2") await shot(p, ".insp .insp-presets", "fx-presets");
  await p.context().close();
}

// Waiting states
p = await page("?session=Handshaking", 1500, 700);
await p.screenshot({ path: `${OUT}connecting.png`, clip: { x: 0, y: 0, width: 1100, height: 60 } });
console.log("✔ connecting");
await p.context().close();

p = await page("?live&about", 1500, 900);
await shot(p, ".about-card", "about");
await p.context().close();

p = await page("?live", 1500, 900);
await p.locator(".appmenu-button").click();
await p.waitForTimeout(400);
await p.screenshot({ path: `${OUT}menu.png`, clip: { x: 1500 - 330, y: 0, width: 330, height: 150 } });
console.log("✔ menu");
await p.context().close();

p = await page("?pairing", 1500, 900);
await shot(p, ".pairing-card", "pairing");
await p.context().close();

// Mini window of the tray icon
p = await page("?live#mini", 200, 470);
await p.screenshot({ path: `${OUT}mini-fader.png` });
console.log("✔ mini-fader");
await p.context().close();

await browser.close();
