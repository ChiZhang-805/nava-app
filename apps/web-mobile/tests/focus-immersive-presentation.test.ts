import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const journalHtml = readFileSync(new URL("../public/journal/index.html", import.meta.url), "utf8");
const journalCss = readFileSync(new URL("../public/journal/css/home.css", import.meta.url), "utf8");
const journalHostCss = readFileSync(new URL("../public/journal/css/nava-host.css", import.meta.url), "utf8");
const journalApp = readFileSync(new URL("../public/journal/js/app.js", import.meta.url), "utf8");
const dashboard = readFileSync(new URL("../src/features/records/RecordModuleDashboard.tsx", import.meta.url), "utf8");
const wakeLock = readFileSync(new URL("../src/services/focusImmersion.ts", import.meta.url), "utf8");

test("immersive focus presents one readable timer with a flowing remaining-time treatment", () => {
  assert.match(journalHtml, /class="timer-flow" aria-hidden="true"/);
  assert.match(journalHtml, /class="focus-state sr-only"/);
  assert.doesNotMatch(journalHtml, />正在专注</);
  assert.match(journalCss, /\.timer-ring circle \{[\s\S]*stroke-width:10/);
  assert.match(journalCss, /\.ring-progress \{[\s\S]*stroke:#2d9271/);
  assert.match(journalCss, /--focus-remaining/);
  assert.match(journalCss, /\.timer-flow-upper i \{ height:calc\(var\(--focus-remaining\) \* 100%\) \}/);
  assert.match(journalApp, /style\.setProperty\("--focus-remaining", String\(remainingRatio\)\)/);
});

test("focus companion is enlarged and entry recovery bubbles cannot leak into the timer scene", () => {
  assert.match(journalCss, /#focus-companion \{[\s\S]*width:128px;[\s\S]*height:96px/);
  assert.match(journalCss, /\.focus-footer \{[\s\S]*font-size:16px/);
  assert.match(journalHostCss, /\.screen\[data-scene="focus"\] #entry-bubble[^{]*\{display:none!important\}/);
});

test("screen awake remains a real silent best-effort wake lock", () => {
  assert.match(wakeLock, /NavaWakeLock/);
  assert.match(wakeLock, /navigator as WakeLockNavigator\)\.wakeLock!\.request\("screen"\)/);
  assert.doesNotMatch(wakeLock, /<video|createElement\(["']video["']\)/);
  assert.match(journalApp, /awake\.onclick=\(\)=>\{const enabled=[\s\S]*NavaJournal\.call\('wake',\{enabled\}\)\.catch\(\(\)=>\{\}\);\}/);
  assert.doesNotMatch(journalApp, /常亮已关闭或当前设备不支持|无法开启屏幕常亮/);
  assert.doesNotMatch(dashboard, /重试屏幕常亮|重试常亮|系统没有授予屏幕常亮|屏幕常亮申请失败/);
});
