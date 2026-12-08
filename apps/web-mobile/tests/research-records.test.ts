import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildResearchSnapshot, RESEARCH_FIELDS, researchMinuteOffset, selectResearchRevisions, type ObservationRevision } from "../src/services/researchRecords.ts";

const owner = "user-a", date = "2026-12-01", issue = "2026-12-03T00:00:00Z";
function revision(id: string, category: string, fields: Record<string, unknown> = {}, options: Partial<ObservationRevision> = {}): ObservationRevision {
  return {
    id: `${id}:1`, entry_id: id, user_id: owner, version: 1, operation: "create", entry_type: "first",
    available_at: "2026-12-02T01:00:00Z", period_end_at: "2026-12-01T16:00:00Z",
    snapshot: { id, user_id: owner, category, record_date: date, fields, source: "manual", estimated: false,
      observation: { observedAt: "2026-12-01T12:00:00Z", periodStartAt: "2026-11-30T16:00:00Z", periodEndAt: "2026-12-01T16:00:00Z", timeZone: "Asia/Shanghai", timeStepMin: 5, coverage: "day", provenance: "manual" } },
    ...options,
  };
}
const snapshot = (rows: ObservationRevision[], at = issue) => buildResearchSnapshot({ userId: owner, issueAt: at, journalRevisions: rows });

test("selects the last visible revision after filtering receipts and covered periods", () => {
  const first = revision("mood", "mood", { moodScore: 30 });
  const correction = revision("mood", "mood", { moodScore: 80 }, { id: "mood:2", version: 2, entry_type: "correction", operation: "update", available_at: "2026-12-04T00:00:00Z" });
  assert.equal(snapshot([correction, first]).records[0].values.mood_score, 30);
  correction.available_at = "2026-12-02T02:00:00Z";
  correction.period_end_at = "2026-12-04T00:00:00Z";
  assert.equal(snapshot([correction, first]).records[0].values.mood_score, 30);
  correction.period_end_at = first.period_end_at;
  assert.equal(snapshot([first, correction]).records[0].values.mood_score, 80);
});

test("a deletion removes a visible record only after its server receipt", () => {
  const first = revision("mood", "mood", { moodScore: 30 });
  const deletion = { ...first, id: "mood:2", version: 2, operation: "delete" as const, entry_type: "delete" as const, available_at: "2026-12-02T04:00:00Z", period_end_at: "2026-12-02T04:00:00Z" };
  assert.equal(snapshot([first, deletion], "2026-12-02T03:00:00Z").records.length, 1);
  assert.equal(snapshot([first, deletion]).records.length, 0);
});

test("a future-cover correction cannot resurrect an entry after an eligible tombstone", () => {
  const first = revision("mood", "mood", { moodScore: 30 });
  const correction = { ...first, id: "mood:2", version: 2, operation: "update" as const, period_end_at: "2026-12-05T00:00:00Z" };
  const deletion = { ...first, id: "mood:3", version: 3, operation: "delete" as const, available_at: "2026-12-02T04:00:00Z", period_end_at: "2026-12-02T04:00:00Z" };
  assert.equal(snapshot([first, correction, deletion]).records.length, 0);
});

test("excludes unknown legacy availability, unzoned timestamps, other owners and corrupt identity", () => {
  const baseline = revision("old", "mood", { moodScore: 70 }, { operation: "baseline", period_end_at: null });
  const unzoned = revision("unzoned", "mood", {}, { available_at: "2026-12-01T12:00:00" });
  const other = revision("other", "mood", {}, { user_id: "user-b" });
  const mismatch = revision("bad", "mood", { moodScore: 20 });
  mismatch.snapshot.user_id = "user-b";
  assert.equal(snapshot([baseline, unzoned, other, mismatch]).records.length, 0);
  assert.throws(() => snapshot([], "bad"), /issue timestamp/);
});

test("retains PostgreSQL submillisecond receipt order at the issue boundary", () => {
  const first = revision("a", "mood", { moodScore: 10 }, { available_at: "2026-12-02T12:00:00.000000+00:00" });
  const correction = { ...first, id: "a:2", version: 2, available_at: "2026-12-02T12:00:00.000001+00:00" };
  assert.equal(selectResearchRevisions([first, correction], owner, "2026-12-02T12:00:00.000Z")[0].version, 1);
  assert.equal(selectResearchRevisions([first, correction], owner, "2026-12-02T12:00:00.000001Z")[0].version, 2);
});

test("maps independent sleep events across midnight and subtracts known WASO only", () => {
  const row = revision("sleep", "sleep", { bedtime: "00:30", bedDate: date, wakeTime: "07:30", wakeDate: date,
    startedAt: "2026-11-30T16:30:00Z", endedAt: "2026-11-30T23:30:00Z", inBedTime: "23:45", inBedDate: "2026-11-30", outOfBedTime: "07:45", outOfBedDate: date,
    sleepLatencyMinutes: 45, wasoMinutes: 15, napMinutes: 20, hours: 7 });
  const values = snapshot([row]).records[0].values;
  assert.equal(values.bedtime_min, -15); assert.equal(values.sleep_onset_min, 30); assert.equal(values.wake_min, 450);
  assert.equal(values.out_of_bed_min, 465); assert.equal(values.sleep_latency_min, 45); assert.equal(values.waso_min, 15);
  assert.equal(values.sleep_duration_min, 405); assert.equal(values.nap_min, 20);
  delete (row.snapshot.fields as Record<string, unknown>).wasoMinutes;
  assert.equal(snapshot([row]).records[0].values.sleep_duration_min, null, "rounded legacy interval is not known asleep duration");
});

test("does not substitute waking for getting up or onset for going to bed", () => {
  const values = snapshot([revision("sleep", "sleep", { bedtime: "23:00", bedDate: "2026-11-30", wakeTime: "07:00", wakeDate: date, hours: 8 })]).records[0].values;
  assert.equal(values.sleep_onset_min, -60); assert.equal(values.wake_min, 420);
  assert.equal(values.bedtime_min, null); assert.equal(values.out_of_bed_min, null); assert.equal(values.sleep_latency_min, null);
});

test("clock offsets use explicit timezone and full local dates, not host zone or modulo", () => {
  assert.equal(researchMinuteOffset("2026-12-02T00:30:00+08:00", date, "Asia/Shanghai"), 1470);
  assert.equal(researchMinuteOffset("2026-11-30T23:30:00+08:00", date, "Asia/Shanghai"), -30);
  assert.equal(researchMinuteOffset("2026-12-01T08:00:15Z", date, "Asia/Shanghai"), 960.25);
  assert.equal(researchMinuteOffset("2026-12-01T08:00:15", date, "Asia/Shanghai"), null);
  assert.equal(researchMinuteOffset("2026-12-01T08:00:00Z", "2026-02-30", "UTC"), null);
  assert.equal(researchMinuteOffset("2026-12-01T08:00:00Z", date, "bad/zone"), null);
});

test("DST wall-clock offsets and elapsed sleep duration are distinct", () => {
  assert.equal(researchMinuteOffset("2026-11-01T01:30:00-04:00", "2026-11-01", "America/New_York"), 90);
  assert.equal(researchMinuteOffset("2026-11-01T01:30:00-05:00", "2026-11-01", "America/New_York"), 90);
  const row = revision("sleep", "sleep", { startedAt: "2026-11-01T00:30:00-04:00", endedAt: "2026-11-01T02:30:00-05:00", wasoMinutes: 0 });
  row.snapshot.record_date = "2026-11-01";
  row.snapshot.observation = { observedAt: "2026-11-01T02:30:00-05:00", periodStartAt: "2026-11-01T00:30:00-04:00", periodEndAt: "2026-11-01T02:30:00-05:00", timeZone: "America/New_York", coverage: "interval", provenance: "manual" };
  row.period_end_at = "2026-11-01T02:30:00-05:00";
  const values = snapshot([row]).records[0].values;
  assert.equal(values.sleep_onset_min, 30); assert.equal(values.wake_min, 150); assert.equal(values.sleep_duration_min, 180);
});

test("unknown is null, explicit zero remains zero and numeric strings are not measurements", () => {
  const values = snapshot([revision("mood", "mood", { intensity: 8, moodScore: 0, stressScore: null, fatigueScore: "0", socialMinutes: 0 })]).records[0].values;
  assert.equal(values.mood_score, 0); assert.equal(values.stress_score, null); assert.equal(values.fatigue_score, null); assert.equal(values.social_min, 0);
  assert.equal(values.energy_kcal, null);
  assert.equal(snapshot([revision("mood", "mood", { intensity: 8, mood: "happy" })]).records[0].values.mood_score, null);
});

test("maps only explicitly named first contact and day activity events", () => {
  const mood = revision("mood", "mood", { firstContactTime: "09:15", socialMinutes: 45, moodScore: 70, stressScore: 20, fatigueScore: 35 });
  const focus = revision("focus", "focus", { dayActivityStartTime: "08:45", screenMinutes: 180, durationMinutes: 50 });
  focus.snapshot.focus = { elapsedMs: 1_830_000, startedAt: "2026-12-01T02:00:00Z" };
  const values = snapshot([mood, focus]).days[0].values;
  assert.equal(values.first_contact_min, 555); assert.equal(values.day_activity_start_min, 525); assert.equal(values.social_min, 45);
  assert.equal(values.focus_min, 30.5); assert.equal(values.screen_min, 180); assert.equal(values.stress_score, 20); assert.equal(values.fatigue_score, 35);
  delete (focus.snapshot.fields as Record<string, unknown>).dayActivityStartTime;
  delete (focus.snapshot.focus as Record<string, unknown>).elapsedMs;
  const unknown = snapshot([focus]).records[0].values;
  assert.equal(unknown.focus_min, null); assert.equal(unknown.day_activity_start_min, null);
});

test("first and last meals use real meal clocks, dinner requires explicit dinner", () => {
  const breakfast = revision("b", "food", { meal: "早餐", mealTime: "08:00", calories: 400, protein: 15, fat: 10, carbs: 50, fiber: 4, waterMl: 250, caffeineMg: 50 });
  const lunch = revision("l", "food", { meal: "午餐", mealTime: "12:30", calories: 650, fiber: 3 });
  let result = snapshot([breakfast, lunch]);
  assert.equal(result.days[0].values.first_meal_min, 480); assert.equal(result.days[0].values.last_meal_min, 750); assert.equal(result.days[0].values.dinner_min, null);
  const dinner = revision("d", "food", { meal: "晚餐", mealTime: "18:45", calories: 500, protein: 20, fat: 5, carbs: 60, fiber: 6, waterMl: 500, caffeineMg: 0 });
  result = snapshot([breakfast, lunch, dinner]);
  const values = result.days[0].values;
  assert.equal(values.dinner_min, 1125); assert.equal(values.last_meal_min, 1125); assert.equal(values.energy_kcal, 1550);
  assert.equal(values.protein_g, 35); assert.equal(values.fat_g, 15); assert.equal(values.carbohydrate_g, 110); assert.equal(values.fiber_g, 13);
  assert.equal(values.water_ml, 750); assert.equal(values.caffeine_mg, 50);
  assert.equal(result.days[0].coverage.energy_kcal, "known_subtotal", "known meals do not establish whole-day completeness");
  assert.equal(result.days[0].evidence.energy_kcal?.length, 3);
});

test("does not infer meal time from sync receipt or claim morning subtotals are daily totals", () => {
  const row = revision("b", "food", { meal: "早餐", calories: 200 });
  row.available_at = "2026-12-01T01:00:00Z"; row.period_end_at = "2026-12-01T00:30:00Z";
  row.snapshot.observation = { observedAt: row.period_end_at, periodStartAt: row.period_end_at, periodEndAt: row.period_end_at, timeZone: "Asia/Shanghai", provenance: "manual", coverage: "event" };
  const result = snapshot([row], "2026-12-01T02:00:00Z");
  assert.equal(result.days[0].values.energy_kcal, 200); assert.equal(result.days[0].coverage.energy_kcal, "known_subtotal");
  assert.equal(result.days[0].values.first_meal_min, null);
});

test("whole-day summaries wait until day end and latest reports replace rather than sum", () => {
  const one = revision("one", "sport", { activity: "walk", durationMinutes: 20, steps: 4000, sedentaryMinutes: 360, wearHours: 10, restingHrBpm: 60, hrvSdnnMs: 40.5 });
  one.available_at = "2026-12-01T04:00:00Z";
  assert.equal(snapshot([one], "2026-12-01T05:00:00Z").records.length, 0);
  const two = revision("two", "sport", { activity: "cycle", durationMinutes: 30, steps: 5000, sedentaryMinutes: 390, wearHours: 12, restingHrBpm: 62, hrvSdnnMs: 42.1 });
  (two.snapshot.observation as Record<string, unknown>).observedAt = "2026-12-01T13:00:00Z";
  const result = snapshot([one, two]);
  assert.equal(result.days[0].values.steps, 5000); assert.equal(result.days[0].values.sedentary_min, 390); assert.equal(result.days[0].values.wear_hours, 12);
  assert.equal(result.days[0].values.exercise_min, 50); assert.equal(result.days[0].coverage.exercise_min, "known_subtotal");
  assert.equal(result.days[0].values.resting_hr_bpm, 62); assert.equal(result.days[0].values.hrv_sdnn_ms, 42.1);
});

test("does not reinterpret partial-day steps or instrument coverage as wear hours", () => {
  const row = revision("s", "sport", { steps: 200, sedentaryMinutes: 0, activityCoverageHours: 24, hrvRmssdMs: 45, durationMinutes: 10 });
  (row.snapshot.observation as Record<string, unknown>).coverage = "interval";
  const values = snapshot([row]).records[0].values;
  assert.equal(values.steps, null); assert.equal(values.sedentary_min, null); assert.equal(values.wear_hours, null); assert.equal(values.hrv_sdnn_ms, null);
});

test("clinical values preserve source and units and never receive research labels", () => {
  const row = revision("clinic", "ignored");
  row.snapshot.values = { systolic_mmhg: 120, diastolic_mmhg: 80, oral_temp_c: 36.6, glucose_mmol_l: 5.25, insulin_uiu_ml: 7.2,
    triglycerides_mmol_l: 1.1, hdl_mmol_l: 1.5, hscrp_mg_l: 0.45, creatinine_umol_l: 74, label: 1, score: 6, truth: { mood_score: 99 } };
  row.snapshot.source_label = "Hospital report";
  row.snapshot.observation = { observedAt: "2026-12-01T00:00:00Z", periodStartAt: "2026-12-01T00:00:00Z", periodEndAt: "2026-12-01T00:00:00Z", timeZone: "Asia/Shanghai", provenance: "clinical_record", timeStepMin: 5, coverage: "event" };
  const result = buildResearchSnapshot({ userId: owner, issueAt: issue, journalRevisions: [], clinicalRevisions: [row] });
  assert.deepEqual(result.records[0].values, Object.fromEntries(RESEARCH_FIELDS.map(field => [field, (row.snapshot.values as Record<string, number>)[field] ?? null])));
  assert.equal(result.records[0].time_unit_min, null); assert.equal(result.records[0].source, "clinical_record"); assert.equal(result.records[0].source_label, "Hospital report");
  assert.ok(!JSON.stringify(result).includes('"label"')); assert.ok(!JSON.stringify(result).includes('"truth"')); assert.ok(!JSON.stringify(result).includes('"score"'));
});

test("face observations remain intact without becoming surrogate clinical measurements", () => {
  const row = revision("f", "face", { feeling: "tired", fatigueScore: 80, systolic_mmhg: 120 });
  assert.ok(Object.values(snapshot([row]).records[0].values).every(value => value === null));
});

test("records retain manual/estimated/device provenance without quantizing measurements", () => {
  const row = revision("s", "sport", { hrvSdnnMs: 42.17 });
  row.snapshot.estimated = true;
  (row.snapshot.observation as Record<string, unknown>).provenance = "device";
  const mapped = snapshot([row]).records[0];
  assert.equal(mapped.values.hrv_sdnn_ms, 42.17); assert.equal(mapped.time_unit_min, null); assert.equal(mapped.source, "device"); assert.equal(mapped.estimated, true);
});

test("audited device days reuse named measurements and do not double count journal sessions", () => {
  const row = revision("device", "ignored");
  row.snapshot = { ...row.snapshot, source: "apple_health", resting_heart_rate: 58, heart_rate_variability_sdnn: 36.75, activity_coverage_hours: 24,
    sleep_start_at: "2026-11-30T15:00:00Z", sleep_end_at: "2026-12-01T05:00:00Z",
    raw_payload: { steps: 6400, exerciseMinutes: 45, sleepMinutes: 480, hrvRmssdMs: 55, restingHeartRate: 58, heartRateVariabilitySDNN: 36.75,
      sourceMetadata: { activityWindowEndAt: "2026-12-01T16:00:00Z", samples: {
        restingHeartRate: { startAt: "2026-12-01T01:00:00Z", endAt: "2026-12-01T01:02:00Z", sourceBundle: "device.bundle", quantityType: "HKQuantityTypeIdentifierRestingHeartRate", unit: "count/min" },
        heartRateVariabilitySDNN: { startAt: "2026-12-01T02:00:00Z", endAt: "2026-12-01T02:01:00Z", sourceBundle: "device.bundle", quantityType: "HKQuantityTypeIdentifierHeartRateVariabilitySDNN", unit: "ms" },
      } } } };
  (row.snapshot.observation as Record<string, unknown>).provenance = "device";
  const manual = revision("walk", "sport", { activity: "walk", durationMinutes: 30, steps: 6000 });
  const result = buildResearchSnapshot({ userId: owner, issueAt: issue, journalRevisions: [manual], healthRevisions: [row] });
  const device = result.records.find(record => record.group === "device")!;
  assert.equal(device.values.steps, 6400); assert.equal(device.values.resting_hr_bpm, 58); assert.equal(device.values.hrv_sdnn_ms, 36.75);
  assert.equal(device.values.wear_hours, null); assert.equal(device.values.sleep_onset_min, null); assert.equal(device.values.sleep_duration_min, null);
  assert.equal(device.source_label, "apple_health"); assert.equal(device.time_unit_min, null);
  assert.equal(device.measurement_times.hrv_sdnn_ms?.end_at, "2026-12-01T02:01:00Z");
  assert.equal(result.days[0].values.exercise_min, 45); assert.equal(result.days[0].coverage.exercise_min, "reported_day");
  assert.deepEqual(result.days[0].evidence.exercise_min, [{ form_id: "device:device", revision: 1 }]);
  row.period_end_at = null;
  assert.equal(buildResearchSnapshot({ userId: owner, issueAt: issue, journalRevisions: [], healthRevisions: [row] }).records.length, 0);
});

test("device exports reject retained scalars, partial query totals and mismatched HRV evidence", () => {
  const row = revision("device", "ignored");
  row.snapshot = { ...row.snapshot, resting_heart_rate: 58, heart_rate_variability_sdnn: 36.75, raw_payload: {
    steps: 1000, exerciseMinutes: 10, heartRateVariabilitySDNN: 32,
    sourceMetadata: { activityWindowEndAt: "2026-12-01T04:00:00Z", samples: { heartRateVariabilitySDNN: { startAt: "2026-12-01T02:00:00Z", endAt: "2026-12-01T02:01:00Z", quantityType: "RMSSD", unit: "ms" } } },
  } };
  (row.snapshot.observation as Record<string, unknown>).provenance = "device";
  (row.snapshot.observation as Record<string, unknown>).observedAt = null;
  const result = buildResearchSnapshot({ userId: owner, issueAt: issue, journalRevisions: [], healthRevisions: [row] });
  const values = result.records[0].values;
  assert.equal(values.resting_hr_bpm, null); assert.equal(values.hrv_sdnn_ms, null); assert.equal(values.steps, null); assert.equal(values.exercise_min, null);
  assert.equal(result.records[0].observed_at, null);
});

test("different time zones are not silently combined into one daily feature vector", () => {
  const a = revision("a", "mood", { moodScore: 40 }), b = revision("b", "mood", { moodScore: 70 });
  (b.snapshot.observation as Record<string, unknown>).timeZone = "Europe/London";
  assert.equal(snapshot([a, b]).days.length, 2);
});

test("every research field has an explicit storage, semantic and provenance inventory", () => {
  const contract = JSON.parse(readFileSync(new URL("../../../contracts/data/research-records.contract.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(contract.fields).sort(), [...RESEARCH_FIELDS].sort());
  for (const field of RESEARCH_FIELDS) {
    assert.ok(contract.fields[field].unit, field);
    assert.ok(contract.fields[field].storage.length, field);
    assert.ok(contract.fields[field].rule, field);
  }
});
