import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { weeklyRecordedDateCount } from "../src/services/weeklyReportPrefetchPolicy.ts";
import type { TrendBundle } from "../src/types.ts";

const hookSource = readFileSync(new URL("../src/hooks/useWeeklyReportPrefetch.ts", import.meta.url), "utf8");
const journalSource = readFileSync(new URL("../src/services/journal.ts", import.meta.url), "utf8");
const recordsSource = readFileSync(new URL("../src/services/records.ts", import.meta.url), "utf8");
const healthSource = readFileSync(new URL("../src/services/health.ts", import.meta.url), "utf8");
const reportSource = readFileSync(new URL("../src/services/healthReport.ts", import.meta.url), "utf8");
const prefetchSource = readFileSync(new URL("../src/services/weeklyReportPrefetch.ts", import.meta.url), "utf8");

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

test("the authenticated hook pre-generates silently and isolates account changes", () => {
  assert.match(hookSource, /subscribeHealthSyncCompletion\(userId/);
  assert.match(hookSource, /detail\.userId !== userId/);
  assert.match(hookSource, /clearHealthReportCache\(userId\)/);
  assert.match(hookSource, /rerun = true/);
  assert.match(hookSource, /naturalWeekDateRange\(new Date\(`\$\{detail\.recordDate\}T12:00:00`\)\)\.endDate/);
  assert.match(hookSource, /recentPreparableWeekEnds\(deviceDate\)/);
  assert.match(prefetchSource, /getTrends\(input\.userId, latestEnd\)/);
  assert.match(prefetchSource, /for \(const endDate of endDates\)/);
  assert.match(reportSource, /const baseKey = `\$\{userKey\}:/);
  assert.match(reportSource, /cacheEpoch\.get\(userKey\)/);
  assert.match(reportSource, /export function peekHealthAiReport/);
});

test("successful record, journal, backfill, and health writes invalidate the weekly source", () => {
  assert.match(journalSource, /emitWeeklyReportSourceChanged\(\{userId,recordDate:saved\.recordDate,source:'journal'\}\)/);
  assert.equal(recordsSource.match(/emitWeeklyReportSourceChanged\(\{ userId: input\.userId,[^\n]+source: "record" \}\)/g)?.length, 8);
  assert.match(healthSource, /if \(saved\.uploaded > 0\) emitWeeklyReportSourceChanged/);
  assert.ok(healthSource.lastIndexOf("emitWeeklyReportSourceChanged") > healthSource.indexOf("if (response.error) throw response.error"));
});
