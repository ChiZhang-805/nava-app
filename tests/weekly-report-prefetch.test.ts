import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { executeWeeklyPrefetchQueue, weeklyRecordedDateCount } from "../src/services/weeklyReportPrefetchPolicy.ts";
import type { TrendBundle } from "../src/types.ts";

const hookSource = readFileSync(new URL("../src/hooks/useWeeklyReportPrefetch.ts", import.meta.url), "utf8");
const journalSource = readFileSync(new URL("../src/services/journal.ts", import.meta.url), "utf8");
const recordsSource = readFileSync(new URL("../src/services/records.ts", import.meta.url), "utf8");
const healthSource = readFileSync(new URL("../src/services/health.ts", import.meta.url), "utf8");
const reportSource = readFileSync(new URL("../src/services/healthReport.ts", import.meta.url), "utf8");
const prefetchSource = readFileSync(new URL("../src/services/weeklyReportPrefetch.ts", import.meta.url), "utf8");
const appSource = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

test("a completed request after sign-out is not reported as a current result", async () => {
  let current = true;
  const result = await executeWeeklyPrefetchQueue({
    endDates: ["2026-11-22"],
    isCurrent: () => current,
    prepare: async () => ({ sourceRevision: "a" }),
    generate: async () => { current = false; },
  });
  assert.equal(result[0].status, "cancelled");
});
const policySource = readFileSync(new URL("../src/services/weeklyReportPrefetchPolicy.ts", import.meta.url), "utf8");

function bundle(dates: Partial<Record<"moods" | "sleeps" | "exercises" | "nutritions" | "focus" | "faces", string[]>>, journal: string[] = []) {
  const rows = (values: string[] = []) => values.map((record_date, index) => ({ id: `${record_date}-${index}`, record_date }));
  return {
    moods: rows(dates.moods), sleeps: rows(dates.sleeps), exercises: rows(dates.exercises),
    nutritions: rows(dates.nutritions), focus: rows(dates.focus), faces: rows(dates.faces),
    focusDistributions: [], healthMetrics: [], rhythms: [],
    journal: journal.map((recordDate, index) => ({ id: `j-${index}`, category: "mood", recordDate, data: {}, createdAt: `${recordDate}T12:00:00Z` })),
  } as unknown as TrendBundle;
}

test("weekly pre-generation eligibility counts distinct recorded dates only inside the completed week", () => {
  const trends = bundle({
    moods: ["2026-11-16", "2026-11-17", "2026-11-23"],
    sleeps: ["2026-11-16", "2026-11-18"],
    exercises: ["2026-11-19"],
  }, ["2026-11-20", "2026-11-15"]);
  assert.equal(weeklyRecordedDateCount(trends, "2026-11-16", "2026-11-22"), 5);
  assert.equal(weeklyRecordedDateCount(trends, "2026-11-17", "2026-11-22"), 4);
  assert.equal(weeklyRecordedDateCount(null, "2026-11-16", "2026-11-22"), 0);
});

test("weekly eligibility mirrors projected journal, rhythm, and meaningful health evidence", () => {
  const trends = bundle({}, ["2026-11-16"]);
  trends.journal?.push({ id: "face-journal", category: "face", recordDate: "2026-11-17", data: {}, createdAt: "2026-11-17T12:00:00Z" });
  trends.rhythms.push({ id: "rhythm", record_date: "2026-11-18", score: 80, confidence: 0.8, model_version: "test" });
  trends.healthMetrics.push(
    { id: "empty", record_date: "2026-11-19", latest_heart_rate: null, resting_heart_rate: null, heart_rate_variability_sdnn: null, blood_oxygen: null, source: "apple_health" },
    { id: "meaningful", record_date: "2026-11-20", latest_heart_rate: 75, resting_heart_rate: null, heart_rate_variability_sdnn: null, blood_oxygen: null, source: "apple_health" },
  );
  assert.equal(weeklyRecordedDateCount(trends, "2026-11-16", "2026-11-22"), 3);
});

test("weekly queue de-duplicates work and always prepares the newest week first", async () => {
  const prepared: string[] = [];
  const generated: string[] = [];
  const result = await executeWeeklyPrefetchQueue({
    endDates: ["2026-11-08", "2026-11-22", "2026-11-15", "2026-11-22"],
    prepare: async (endDate) => { prepared.push(endDate); return endDate; },
    generate: async (endDate) => { generated.push(endDate); },
  });
  assert.deepEqual(prepared, ["2026-11-22", "2026-11-15", "2026-11-08"]);
  assert.deepEqual(generated, prepared);
  assert.deepEqual(result.map((entry) => entry.status), ["generated", "generated", "generated"]);
});

test("one failed week is not blindly retried and cannot block the remaining weeks", async () => {
  const attempts = new Map<string, number>();
  const result = await executeWeeklyPrefetchQueue({
    endDates: ["2026-11-15", "2026-11-22"],
    prepare: async (endDate) => endDate,
    generate: async (endDate) => {
      attempts.set(endDate, (attempts.get(endDate) ?? 0) + 1);
      if (endDate === "2026-11-22") throw new Error("transient provider failure");
    },
  });
  assert.deepEqual(result, [
    { endDate: "2026-11-22", status: "failed" },
    { endDate: "2026-11-15", status: "generated" },
  ]);
  assert.equal(attempts.get("2026-11-22"), 1);
  assert.equal(attempts.get("2026-11-15"), 1);
});

test("an account cancellation never reports unfinished generation as successful", async () => {
  let current = true;
  let generated = 0;
  const result = await executeWeeklyPrefetchQueue({
    endDates: ["2026-11-22", "2026-11-15"],
    isCurrent: () => current,
    prepare: async (endDate) => {
      if (endDate === "2026-11-22") current = false;
      return endDate;
    },
    generate: async () => { generated += 1; },
  });
  assert.equal(generated, 0);
  assert.deepEqual(result.map((entry) => entry.status), ["cancelled", "cancelled"]);
});

test("the authenticated hook pre-generates silently and isolates account changes", () => {
  assert.match(appSource, /useWeeklyReportPrefetch\(\{ userId: user\?\.id \?\? null, deviceDate, locale \}\)/);
  assert.match(hookSource, /subscribeHealthSyncCompletion\(userId/);
  assert.match(hookSource, /detail\.userId !== userId/);
  assert.match(hookSource, /clearHealthReportCache\(userId\)/);
  assert.match(hookSource, /rerun = true/);
  assert.match(hookSource, /naturalWeekDateRange\(new Date\(`\$\{detail\.recordDate\}T12:00:00`\)\)\.endDate/);
  assert.match(hookSource, /recentPreparableWeekEnds\(deviceDate\)/);
  assert.match(prefetchSource, /getTrends\(input\.userId, latestEnd\)/);
  assert.match(prefetchSource, /resolveConsentFlag\(profile\.ai_personalization_consent/);
  assert.match(policySource, /for \(const endDate of endDates\)/);
  assert.match(reportSource, /const baseKey = `\$\{userKey\}:/);
  assert.match(reportSource, /cacheEpoch\.get\(userKey\)/);
  assert.match(reportSource, /userKey !== input\.expectedUserId/);
  assert.match(reportSource, /export function peekHealthAiReport/);
});

test("successful record, journal, backfill, and health writes invalidate the weekly source", () => {
  assert.match(journalSource, /emitWeeklyReportSourceChanged\(\{userId,recordDate:saved\.recordDate,source:'journal'\}\)/);
  assert.equal(recordsSource.match(/emitWeeklyReportSourceChanged\(\{ userId: input\.userId,[^\n]+source: "record" \}\)/g)?.length, 8);
  assert.match(healthSource, /if \(saved\.uploaded > 0\) emitWeeklyReportSourceChanged/);
  assert.ok(healthSource.lastIndexOf("emitWeeklyReportSourceChanged") > healthSource.indexOf("if (response.error) throw response.error"));
});
