/** Issue-time export of confirmed observations. No research labels or inferred N scores. */
export const RESEARCH_FIELDS = [
  "sleep_onset_min", "wake_min", "out_of_bed_min", "sleep_latency_min", "waso_min", "sleep_duration_min", "bedtime_min", "nap_min",
  "first_contact_min", "day_activity_start_min", "focus_min",
  "first_meal_min", "last_meal_min", "dinner_min", "energy_kcal", "protein_g", "fat_g", "carbohydrate_g", "fiber_g", "water_ml", "caffeine_mg",
  "mood_score", "stress_score", "fatigue_score", "exercise_min", "sedentary_min", "screen_min", "social_min",
  "steps", "resting_hr_bpm", "hrv_sdnn_ms", "wear_hours",
  "systolic_mmhg", "diastolic_mmhg", "oral_temp_c", "glucose_mmol_l", "insulin_uiu_ml", "triglycerides_mmol_l", "hdl_mmol_l", "hscrp_mg_l", "creatinine_umol_l",
] as const;

export type ResearchField = typeof RESEARCH_FIELDS[number];
export type ResearchValues = Record<ResearchField, number | null>;
export type ResearchCoverage = "latest_observation" | "reported_day" | "known_subtotal" | "recorded_events";
export type RecordObservation = {
  observedAt?: string | null;
  periodStartAt?: string | null;
  periodEndAt?: string | null;
  timeZone?: string | null;
  timeStepMin?: number | null;
  coverage?: "event" | "interval" | "day";
  provenance?: "manual" | "estimated" | "device" | "imported" | "clinical_record";
};

/** Actual append-only history envelope; `snapshot` is the live row at this revision. */
export type ObservationRevision = {
  id: string;
  entry_id: string;
  user_id: string;
  version: number;
  operation: "create" | "update" | "delete" | "baseline";
  entry_type: "first" | "backfill" | "correction" | "delete" | "baseline";
  available_at: string;
  period_end_at: string | null;
  snapshot: Record<string, unknown>;
};

export type ResearchRecord = {
  form_id: string;
  date: string;
  group: string;
  revision: number;
  entry_type: ObservationRevision["entry_type"];
  observed_at: string | null;
  period_start_at: string | null;
  period_end_at: string;
  available_at: string;
  time_zone: string;
  time_unit_min: number | null;
  coverage: RecordObservation["coverage"] | null;
  source: string;
  source_label: string | null;
  estimated: boolean;
  measurement_times: Partial<Record<ResearchField, { start_at: string; end_at: string; source_label: string | null; quantity_type: string; unit: string }>>;
  values: ResearchValues;
};

export type ResearchDay = {
  date: string;
  time_zone: string;
  values: ResearchValues;
  coverage: Partial<Record<ResearchField, ResearchCoverage>>;
  evidence: Partial<Record<ResearchField, Array<{ form_id: string; revision: number }>>>;
  forms_present: string[];
};

const CLINICAL_FIELDS: readonly ResearchField[] = ["systolic_mmhg", "diastolic_mmhg", "oral_temp_c", "glucose_mmol_l", "insulin_uiu_ml", "triglycerides_mmol_l", "hdl_mmol_l", "hscrp_mg_l", "creatinine_umol_l"];
const DAILY_FIELDS = new Set<ResearchField>(["nap_min", "sedentary_min", "screen_min", "social_min", "steps", "wear_hours"]);
const SUBTOTAL_FIELDS = new Set<ResearchField>(["focus_min", "exercise_min", "energy_kcal", "protein_g", "fat_g", "carbohydrate_g", "fiber_g", "water_ml", "caffeine_mg"]);
const formatterCache = new Map<string, Intl.DateTimeFormat>();

const object = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const number = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const text = (value: unknown): string | null => typeof value === "string" && value.trim() ? value : null;
const emptyValues = (): ResearchValues => Object.fromEntries(RESEARCH_FIELDS.map(field => [field, null])) as ResearchValues;

function instant(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/i.test(value) || calendarDay(value.slice(0, 10)) === null) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function instantKey(value: unknown): bigint | null {
  const milliseconds = instant(value);
  if (milliseconds === null) return null;
  // PostgreSQL receipts have microseconds. Do not round a later receipt down onto issue_at.
  const fraction = String(value).match(/\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/i)?.[1] ?? "";
  return BigInt(milliseconds) * 1_000_000n + BigInt(fraction.slice(3).padEnd(6, "0") || "0");
}

function compareInstant(a: unknown, b: unknown): number {
  const first = instantKey(a) ?? 0n, second = instantKey(b) ?? 0n;
  return first < second ? -1 : first > second ? 1 : 0;
}

function calendarDay(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value ? parsed / 86_400_000 : null;
}

function formatter(zone: string): Intl.DateTimeFormat | null {
  try {
    let value = formatterCache.get(zone);
    if (!value) {
      value = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
      if (formatterCache.size >= 64) formatterCache.clear();
      formatterCache.set(zone, value);
    }
    return value;
  } catch { return null; }
}

/** Calendar-clock offset, not elapsed UTC minutes: DST retains the stated local clock. */
export function researchMinuteOffset(at: string, diaryDate: string, timeZone: string): number | null {
  const timestamp = instant(at), anchor = calendarDay(diaryDate), format = formatter(timeZone);
  if (timestamp === null || anchor === null || !format) return null;
  const parts = Object.fromEntries(format.formatToParts(new Date(timestamp)).map(part => [part.type, part.value]));
  const day = calendarDay(`${parts.year}-${parts.month}-${parts.day}`);
  if (day === null) return null;
  return (day - anchor) * 1440 + Number(parts.hour) * 60 + Number(parts.minute) + Number(parts.second) / 60 + (timestamp % 1000) / 60_000;
}

function clockOffset(clock: unknown, date: unknown, diaryDate: string): number | null {
  const day = calendarDay(date), anchor = calendarDay(diaryDate);
  if (day === null || anchor === null || typeof clock !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) return null;
  const [hour, minute] = clock.split(":").map(Number);
  return (day - anchor) * 1440 + hour * 60 + minute;
}

function compareRevision(a: ObservationRevision, b: ObservationRevision): number {
  return a.version - b.version || compareInstant(a.available_at, b.available_at) || a.id.localeCompare(b.id);
}

/** Filter first, rank second. Deletion is a visible revision, never an absent row. */
export function selectResearchRevisions(revisions: readonly ObservationRevision[], userId: string, issueAt: string): ObservationRevision[] {
  const issue = instantKey(issueAt);
  if (!userId || issue === null) throw new Error("A valid owner and issue timestamp are required");
  const selected = new Map<string, ObservationRevision>();
  for (const revision of revisions) {
    const available = instantKey(revision.available_at), end = instantKey(revision.period_end_at);
    if (revision.user_id !== userId || available === null || end === null || available > issue || end > issue || !Number.isInteger(revision.version) || revision.version < 1) continue;
    const existing = selected.get(revision.entry_id);
    if (!existing || compareRevision(revision, existing) > 0) selected.set(revision.entry_id, revision);
  }
  return [...selected.values()].filter(revision => revision.operation !== "delete").sort((a, b) => a.entry_id.localeCompare(b.entry_id));
}

function dateInZone(at: string, zone: string): string | null {
  const timestamp = instant(at), format = formatter(zone);
  if (timestamp === null || !format) return null;
  const parts = Object.fromEntries(format.formatToParts(new Date(timestamp)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function reportedDayComplete(record: ResearchRecord): boolean {
  const endDate = dateInZone(record.period_end_at, record.time_zone);
  const startOffset = record.period_start_at ? researchMinuteOffset(record.period_start_at, record.date, record.time_zone) : null;
  // A full local day ends at the following midnight, including 23/25-hour DST days.
  return record.coverage === "day" && startOffset !== null && startOffset <= 0 && endDate !== null && endDate > record.date;
}

function baseRecord(revision: ObservationRevision, kind: "journal" | "clinical" | "device"): ResearchRecord | null {
  const row = revision.snapshot, observation = object(row.observation);
  if (row.id !== revision.entry_id || row.user_id !== revision.user_id) return null;
  const date = text(row.record_date), zone = text(observation.timeZone), end = text(revision.period_end_at);
  if (!date || calendarDay(date) === null || !zone || !formatter(zone) || !end || instant(end) === null) return null;
  // Missing migration-era metadata stays unknown; ordinary record/history views still retain it.
  const observedAt = text(observation.observedAt), start = text(observation.periodStartAt);
  if ((observedAt && instant(observedAt) === null) || !start || instant(start) === null) return null;
  if (instant(start)! > instant(end)! || (observedAt && instant(observedAt)! > instant(end)!)) return null;
  const provenance = text(observation.provenance) ?? text(row.source) ?? "unknown";
  return {
    form_id: `${kind}:${revision.entry_id}`, date, group: kind === "journal" ? text(row.category) ?? "unknown" : kind,
    revision: revision.version, entry_type: revision.entry_type, observed_at: observedAt, period_start_at: start,
    period_end_at: end, available_at: revision.available_at, time_zone: zone,
    time_unit_min: provenance === "device" || provenance === "clinical_record" ? null : number(observation.timeStepMin),
    coverage: ["event", "interval", "day"].includes(String(observation.coverage)) ? observation.coverage as RecordObservation["coverage"] : null,
    source: provenance, source_label: text(row.source_label) ?? (kind === "device" ? text(row.source) : null), estimated: row.estimated === true || provenance === "estimated",
    values: emptyValues(), measurement_times: {},
  };
}

function mapJournal(revision: ObservationRevision): ResearchRecord | null {
  const record = baseRecord(revision, "journal");
  if (!record) return null;
  const fields = object(revision.snapshot.fields), values = record.values, focus = object(revision.snapshot.focus);
  const copy = (key: ResearchField, input: unknown) => { values[key] = number(input); };
  const clock = (key: ResearchField, value: unknown, day: unknown = record.date) => { values[key] = clockOffset(value, day, record.date); };
  switch (record.group) {
    case "sleep": {
      const start = instant(fields.startedAt), end = instant(fields.endedAt);
      values.sleep_onset_min = start === null ? clockOffset(fields.bedtime, fields.bedDate, record.date) : researchMinuteOffset(String(fields.startedAt), record.date, record.time_zone);
      values.wake_min = end === null ? clockOffset(fields.wakeTime, fields.wakeDate, record.date) : researchMinuteOffset(String(fields.endedAt), record.date, record.time_zone);
      clock("bedtime_min", fields.inBedTime, fields.inBedDate);
      clock("out_of_bed_min", fields.outOfBedTime, fields.outOfBedDate);
      copy("sleep_latency_min", fields.sleepLatencyMinutes);
      copy("waso_min", fields.wasoMinutes);
      copy("nap_min", fields.napMinutes);
      // Existing `hours` is a rounded onset-to-wake interval; do not present it as measured sleep.
      if (start !== null && end !== null && end >= start && values.waso_min !== null) {
        const minutes = (end - start) / 60_000 - values.waso_min;
        values.sleep_duration_min = minutes >= 0 ? minutes : null;
      }
      break;
    }
    case "food":
      clock("first_meal_min", fields.mealTime);
      values.last_meal_min = values.first_meal_min;
      if (fields.meal === "晚餐") values.dinner_min = values.first_meal_min;
      copy("energy_kcal", fields.calories); copy("protein_g", fields.protein); copy("fat_g", fields.fat); copy("carbohydrate_g", fields.carbs);
      copy("fiber_g", fields.fiber); copy("water_ml", fields.waterMl); copy("caffeine_mg", fields.caffeineMg);
      break;
    case "mood":
      copy("mood_score", fields.moodScore); copy("stress_score", fields.stressScore); copy("fatigue_score", fields.fatigueScore);
      clock("first_contact_min", fields.firstContactTime); copy("social_min", fields.socialMinutes);
      break;
    case "focus":
      if (number(focus.elapsedMs) !== null) values.focus_min = Number(focus.elapsedMs) / 60_000;
      clock("day_activity_start_min", fields.dayActivityStartTime); copy("screen_min", fields.screenMinutes);
      break;
    case "sport":
      copy("exercise_min", fields.durationMinutes); copy("sedentary_min", fields.sedentaryMinutes); copy("steps", fields.steps);
      copy("resting_hr_bpm", fields.restingHrBpm); copy("hrv_sdnn_ms", fields.hrvSdnnMs); copy("wear_hours", fields.wearHours);
      break;
    case "face": break; // No physiological values inferred from appearance.
    default: return null;
  }
  for (const field of DAILY_FIELDS) if (!reportedDayComplete(record)) values[field] = null;
  return record;
}

function mapClinical(revision: ObservationRevision): ResearchRecord | null {
  const record = baseRecord(revision, "clinical");
  if (!record) return null;
  const fields = object(revision.snapshot.values);
  for (const field of CLINICAL_FIELDS) record.values[field] = number(fields[field]);
  return record;
}

function mapHealth(revision: ObservationRevision): ResearchRecord | null {
  const record = baseRecord(revision, "device");
  if (!record || !reportedDayComplete(record)) return null;
  const raw = object(revision.snapshot.raw_payload), metadata = object(raw.sourceMetadata), samples = object(metadata.samples);
  for (const [field, rawKey, quantityType, unit] of [
    ["resting_hr_bpm", "restingHeartRate", "HKQuantityTypeIdentifierRestingHeartRate", "count/min"],
    ["hrv_sdnn_ms", "heartRateVariabilitySDNN", "HKQuantityTypeIdentifierHeartRateVariabilitySDNN", "ms"],
  ] as const) {
    const sample = object(samples[rawKey]), start = text(sample.startAt), end = text(sample.endAt);
    const value = number(raw[rawKey]);
    if (value === null || !start || !end || instant(start) === null || instant(end) === null || compareInstant(start, end) > 0 || compareInstant(start, record.period_start_at) < 0 || compareInstant(end, record.period_end_at) > 0 || sample.quantityType !== quantityType || sample.unit !== unit) continue;
    record.values[field] = value;
    record.measurement_times[field] = { start_at: start, end_at: end, source_label: text(sample.sourceBundle), quantity_type: quantityType, unit };
  }
  // A noon query is still partial after midnight. Its retained live columns must not
  // be relabeled a completed day or a new measurement when the next query is empty.
  const queryEnd = instantKey(metadata.activityWindowEndAt), coveredEnd = instantKey(record.period_end_at);
  if (queryEnd !== null && coveredEnd !== null && queryEnd >= coveredEnd) {
    record.values.steps = Number.isInteger(raw.steps) ? number(raw.steps) : null;
    record.values.exercise_min = number(raw.exerciseMinutes);
  }
  // Sampled activity hours are not wear duration. Merged daily sleep may include naps;
  // it is not a single main-night onset/wake interval without source segmentation.
  return record;
}

function compareObservation(a: ResearchRecord, b: ResearchRecord): number {
  return compareInstant(a.observed_at, b.observed_at) || compareInstant(a.available_at, b.available_at) || a.form_id.localeCompare(b.form_id);
}

function aggregateDays(records: readonly ResearchRecord[]): ResearchDay[] {
  const groups = new Map<string, ResearchRecord[]>();
  for (const record of records) {
    const key = `${record.date}|${record.time_zone}`;
    groups.set(key, [...(groups.get(key) ?? []), record]);
  }
  return [...groups.values()].map(group => {
    const day: ResearchDay = { date: group[0].date, time_zone: group[0].time_zone, values: emptyValues(), coverage: {}, evidence: {}, forms_present: [...new Set(group.map(record => record.group))].sort() };
    for (const field of RESEARCH_FIELDS) {
      const candidates = group.filter(record => record.values[field] !== null).sort(compareObservation);
      if (!candidates.length) continue;
      let used: ResearchRecord[];
      if (SUBTOTAL_FIELDS.has(field)) {
        const dailyReports = candidates.filter(record => record.group === "device" && reportedDayComplete(record));
        if (dailyReports.length) {
          const selected = dailyReports[dailyReports.length - 1];
          used = [selected]; day.values[field] = selected.values[field]; day.coverage[field] = "reported_day";
        } else {
          used = candidates;
          day.values[field] = candidates.reduce((sum, record) => sum + record.values[field]!, 0);
          // This is a sum of known entries, never evidence that an entire day was observed.
          day.coverage[field] = "known_subtotal";
        }
      } else if (field === "first_meal_min" || field === "dinner_min" || field === "last_meal_min") {
        const selected = candidates.reduce((best, record) => (field === "last_meal_min" ? record.values[field]! > best.values[field]! : record.values[field]! < best.values[field]!) ? record : best);
        used = [selected]; day.values[field] = selected.values[field]; day.coverage[field] = "recorded_events";
      } else {
        const selected = candidates[candidates.length - 1];
        used = [selected]; day.values[field] = selected.values[field];
        day.coverage[field] = DAILY_FIELDS.has(field) ? "reported_day" : "latest_observation";
      }
      day.evidence[field] = used.map(record => ({ form_id: record.form_id, revision: record.revision }));
    }
    return day;
  }).sort((a, b) => a.date.localeCompare(b.date) || a.time_zone.localeCompare(b.time_zone));
}

/** Caller loads only authorized immutable histories; this mapper additionally checks the owner. */
export function buildResearchSnapshot(input: {
  userId: string;
  issueAt: string;
  journalRevisions: readonly ObservationRevision[];
  clinicalRevisions?: readonly ObservationRevision[];
  healthRevisions?: readonly ObservationRevision[];
}): { issue_at: string; records: ResearchRecord[]; days: ResearchDay[] } {
  const records = [
    ...selectResearchRevisions(input.journalRevisions, input.userId, input.issueAt).map(mapJournal),
    ...selectResearchRevisions(input.clinicalRevisions ?? [], input.userId, input.issueAt).map(mapClinical),
    ...selectResearchRevisions(input.healthRevisions ?? [], input.userId, input.issueAt).map(mapHealth),
  ].filter((record): record is ResearchRecord => record !== null).sort((a, b) => a.date.localeCompare(b.date) || a.form_id.localeCompare(b.form_id));
  return { issue_at: input.issueAt, records, days: aggregateDays(records) };
}
