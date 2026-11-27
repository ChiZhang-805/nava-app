import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(process.env.NAVA_REPO_ROOT || path.join(thisDir, "../.."));

const at = (...segments) => path.join(repoRoot, ...segments);
const text = (...segments) => readFileSync(at(...segments), "utf8");
const json = (...segments) => JSON.parse(text(...segments));
const compact = (value) => value.toLowerCase().replace(/[\s"']/g, "");

test("AI health report schemas match the shipped client and Edge contract", () => {
  const request = json("contracts", "api", "ai-health-report.request.schema.json");
  const response = json("contracts", "api", "ai-health-report.response.schema.json");
  const client = text("apps/web-mobile/src", "services", "healthReport.ts");
  const edge = text("backend/supabase", "functions", "ai-health-report", "index.ts");

  const scopes = ["mood", "sleep", "exercise", "focus", "face", "weekly"];
  assert.deepEqual(request.properties.scope.enum, scopes);
  assert.deepEqual(request.required, ["scope"]);
  assert.equal(request.properties.date.description.includes("Legacy alias"), true);
  assert.match(edge, /body\.endDate\s*\?\?\s*body\.date/);
  assert.match(edge, /body\.refresh\s*===\s*true/);
  for (const scope of scopes) {
    assert.equal(client.includes(`"${scope}"`), true, `client is missing scope ${scope}`);
    assert.equal(edge.includes(`"${scope}"`), true, `Edge function is missing scope ${scope}`);
  }

  assert.equal(response.properties.provider.const, "deepseek");
  assert.deepEqual(
    response.properties.sections.prefixItems.map((entry) => entry.$ref.split("/").at(-1)),
    ["trend", "variation", "association", "action"],
  );
  assert.equal(response.properties.sections.minItems, 4);
  assert.equal(response.properties.sections.maxItems, 4);
  assert.deepEqual(response.$defs.section.required, ["id", "title", "headline", "explanation", "evidence", "action", "confidence"]);
  assert.equal(response.properties.compactBullets.minItems, 4);
  assert.equal(response.properties.compactBullets.maxItems, 5);
  for (const key of ["overview", "sections", "compactBullets", "bullets", "modelVersion", "sourceCount", "periodStart", "periodEnd"]) {
    assert.equal(client.includes(key), true, `client is missing response field ${key}`);
    assert.equal(edge.includes(key), true, `Edge function is missing response field ${key}`);
  }
});

test("weekly eligibility mirrors the production evidence union", () => {
  const contract = json("contracts", "data", "weekly-report-eligibility.contract.json");
  const edge = text("backend/supabase", "functions", "ai-health-report", "index.ts");
  const journal = text("backend/supabase", "functions", "_shared", "journal-daily-inputs.ts");

  assert.equal(contract.period.days, 7);
  assert.equal(contract.period.minimumDistinctRecordedDays, 5);
  assert.match(edge, /recordedDayCount\(context\.payload\)\s*<\s*5/);

  const payloadKeys = ["rhythms", "moods", "sleeps", "exercises", "nutrition", "focus", "faces", "healthMetrics"];
  assert.equal(contract.recordedDaySources.length, payloadKeys.length);
  for (const key of payloadKeys) assert.equal(edge.includes(`"${key}"`), true, `recorded-day union is missing ${key}`);
  assert.match(edge, /Array\.isArray\(root\[key\]\)/);
  assert.match(edge, /dates\.add\(date\)/);

  const projections = {
    mood: "mood_records",
    sleep: "sleep_records",
    sport: "exercise_records",
    food: "nutrition_records",
    focus: "focus_records",
  };
  assert.deepEqual(contract.journalProjection, projections);
  for (const [category, table] of Object.entries(projections)) {
    assert.equal(journal.includes(category), true, `journal projection is missing ${category}`);
    assert.equal(journal.includes(table), true, `journal projection is missing ${table}`);
  }
  assert.deepEqual(contract.journalCategoriesNotProjected, ["face"]);

  for (const field of contract.healthMetricEvidence.nonEmptyScalars) assert.equal(edge.includes(field), true);
  for (const field of contract.healthMetricEvidence.positiveScalars) assert.equal(edge.includes(field), true);
  for (const field of contract.healthMetricEvidence.nonEmptyCollections) assert.equal(edge.includes(field), true);
  for (const field of contract.healthMetricEvidence.positiveCollectionValues) assert.equal(edge.includes(field), true);
});

test("health time, provenance, and missing-value semantics are evidence backed", () => {
  const contract = json("contracts", "data", "health-record-semantics.contract.json");
  const types = text("apps/web-mobile/src", "types.ts");
  const ingest = text("backend/supabase", "functions", "health-sync-ingest", "index.ts");
  const rhythmMigration = text("backend/supabase", "migrations", "202607180001_nava_rhythm_v2.sql");
  const chronologyMigration = text("backend/supabase", "migrations", "202607180003_nava_chronostate_v4.sql");

  assert.equal(contract.ingest.maximumSummariesPerRequest, 31);
  assert.equal(contract.ingest.defaultSource, "apple_health");
  assert.match(ingest, /apple_health/);
  assert.match(ingest, /31/);
  assert.match(rhythmMigration, /unique\s*\(\s*user_id\s*,\s*record_date\s*,\s*source\s*\)/i);
  for (const field of ["record_date", "sleep_start_at", "sleep_end_at", "source"]) {
    assert.equal(types.includes(field), true, `types are missing ${field}`);
  }
  for (const field of ["sleep_start_at", "sleep_end_at", "timezone_offset_minutes", "activity_coverage_hours", "source_metadata"]) {
    assert.equal(chronologyMigration.includes(field), true, `chronology migration is missing ${field}`);
  }
  assert.deepEqual(contract.identity.healthMetricUniqueness, ["user_id", "record_date", "source"]);
  assert.match(contract.ingest.missingValueRule, /not measured zeroes/i);
  assert.match(contract.fields.record_date.meaning, /not an instant/i);
});

test("navigation contract matches current routes and gesture acceptance", () => {
  const contract = json("contracts", "events", "navigation.contract.json");
  const types = text("apps/web-mobile/src", "types.ts");
  const history = text("apps/web-mobile/src", "services", "shellHistory.ts");
  const shell = text("apps/web-mobile/src", "services", "integratedShell.ts");
  const gestureTests = text("apps/web-mobile/tests", "navigation-gestures.test.ts");

  assert.deepEqual(contract.tabs, ["today", "record", "ai", "trends", "profile"]);
  assert.deepEqual(contract.recordModules, ["mood", "sleep", "exercise", "diet", "focus", "face"]);
  for (const tab of contract.tabs) assert.equal(types.includes(`"${tab}"`), true, `types are missing tab ${tab}`);
  for (const module of contract.recordModules) assert.equal(history.includes(`"${module}"`), true, `history is missing module ${module}`);
  for (const [tab, page] of Object.entries(contract.rootPages)) {
    assert.equal(shell.includes(tab), true);
    assert.equal(shell.includes(page), true);
  }
  for (const page of contract.integratedPages) assert.equal(shell.includes(`"${page}"`), true, `integrated shell is missing ${page}`);
  for (const intent of contract.gestureAcceptance.intentStates) assert.equal(gestureTests.includes(intent), true);
  assert.match(history, /navaShell/);
  assert.match(history, /depth/);
});

test("platform matrix distinguishes current evidence from future target paths", () => {
  const matrix = json("contracts", "feature-specs", "platform-matrix.json");
  const expectedTargets = [
    "apps/web-mobile",
    "apps/ios",
    "apps/watchos",
    "apps/android-generic",
    "apps/huawei-harmonyos",
    "apps/xiaomi-hyperos",
  ];
  assert.deepEqual(matrix.platforms.map((platform) => platform.targetPath), expectedTargets);
  assert.equal(matrix.backend.targetPath, "backend/supabase");

  for (const platform of matrix.platforms) {
    for (const evidence of platform.evidence) assert.equal(existsSync(at(...evidence.split("/"))), true, `missing evidence ${evidence}`);
    if (platform.currentPath) assert.equal(existsSync(at(...platform.currentPath.split("/"))), true, `missing current path ${platform.currentPath}`);
  }
  assert.equal(matrix.platforms.find((platform) => platform.id === "ios").status, "webview-primary-native-partial-opt-in");
  assert.equal(matrix.platforms.find((platform) => platform.id === "watchos").status, "iphone-companion");
  assert.equal(matrix.platforms.find((platform) => platform.id === "android-generic").status, "capacitor-shell");
  assert.equal(matrix.platforms.find((platform) => platform.id === "huawei-harmonyos").currentPath, null);
  assert.equal(matrix.platforms.find((platform) => platform.id === "xiaomi-hyperos").currentPath, null);
  assert.equal(existsSync(at("backend/supabase")), true);

  const plist = text("apps/ios/App", "App", "Info.plist");
  const bridge = text("apps/ios/App", "App", "NavaBridgeViewController.swift");
  const androidCandidates = [
    at("apps/android-generic", "app", "src", "main", "java", "health", "nava", "mobile", "MainActivity.java"),
    at("apps/android-generic", "app", "src", "main", "java", "com", "nava", "app", "MainActivity.java"),
    at("apps/android-generic", "app", "src", "main", "java", "com", "nava", "app", "MainActivity.kt"),
  ];
  assert.match(plist, /NavaNativeUIEnabled/);
  assert.match(plist, /<false\/>/);
  assert.match(bridge, /CAPBridgeViewController/);
  const androidMain = androidCandidates.find(existsSync);
  assert.ok(androidMain, "Android MainActivity evidence was not found");
  assert.match(readFileSync(androidMain, "utf8"), /BridgeActivity/);
});

test("brand manifest references unchanged authoritative assets", () => {
  const manifest = json("brand", "assets", "manifest.json");
  assert.equal(manifest.hashAlgorithm, "sha256");
  for (const asset of manifest.assets) {
    const assetPath = at(...asset.path.split("/"));
    assert.equal(existsSync(assetPath), true, `missing brand asset ${asset.path}`);
    assert.equal(statSync(assetPath).size, asset.bytes, `byte size changed for ${asset.path}`);
    const digest = createHash("sha256").update(readFileSync(assetPath)).digest("hex");
    assert.equal(digest, asset.sha256, `hash changed for ${asset.path}`);
  }
});

test("shared token references remain tied to real Web and native values", () => {
  const tokens = json("brand", "tokens", "core.json");
  const globalCss = compact(text("apps/web-mobile/src", "styles", "global.css"));
  const skinCss = compact(text("apps/web-mobile/src", "styles", "app-skins.css"));
  const swift = compact(text("apps/ios/App", "App", "NativeUI", "NavaNativeDesignSystem.swift"));

  for (const value of Object.values(tokens.web.color)) assert.equal(globalCss.includes(compact(value)), true, `global CSS is missing ${value}`);
  assert.equal(globalCss.includes(compact(tokens.web.shadow.elevated)), true);
  for (const value of Object.values(tokens.web.motion)) assert.equal(globalCss.includes(compact(value)), true, `global CSS is missing ${value}`);
  for (const key of ["ink", "muted", "accent", "accent2", "surface", "surfaceAlt", "surfaceStrong", "calendarBackground", "paper"]) {
    assert.equal(skinCss.includes(compact(tokens.defaultSkin[key])), true, `skin CSS is missing ${key}`);
  }
  for (const [key, value] of Object.entries(tokens.iosNative.metrics)) {
    assert.equal(swift.includes(compact(key)), true, `Swift design system is missing ${key}`);
    assert.equal(swift.includes(String(value)), true, `Swift design system is missing ${key} value ${value}`);
  }
  assert.equal(tokens.iosNative.generatedFromWebTokens, false);
});
