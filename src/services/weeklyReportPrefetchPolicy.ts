import type { TrendBundle } from "../types";

export type WeeklyPrefetchQueueStatus = "generated" | "not-eligible" | "cancelled" | "failed";

export async function executeWeeklyPrefetchQueue<T>(input: {
  endDates: string[];
  prepare: (endDate: string) => Promise<T | null>;
  generate: (endDate: string, prepared: T) => Promise<void>;
  isCurrent?: () => boolean;
}) {
  const endDates = [...new Set(input.endDates)].sort((left, right) => right.localeCompare(left));
  const results: Array<{ endDate: string; status: WeeklyPrefetchQueueStatus }> = [];
  for (const endDate of endDates) {
    if (input.isCurrent && !input.isCurrent()) {
      results.push({ endDate, status: "cancelled" });
      continue;
    }
    let prepared: T | null;
    try {
      prepared = await input.prepare(endDate);
    } catch {
      results.push({ endDate, status: "failed" });
      continue;
    }
    if (prepared === null) {
      results.push({ endDate, status: "not-eligible" });
      continue;
    }
    let generated = false;
    if (!input.isCurrent || input.isCurrent()) {
      try {
        await input.generate(endDate, prepared);
        generated = true;
      } catch {
        // A later record/sync signal or app launch can safely retry. Never issue
        // an immediate blind retry that could duplicate a paid model request.
      }
    }
    results.push({
      endDate,
      status: generated ? "generated" : input.isCurrent && !input.isCurrent() ? "cancelled" : "failed",
    });
  }
  return results;
}

export function weeklyRecordedDateCount(bundle: TrendBundle | null, startDate: string, endDate: string) {
  if (!bundle) return 0;
  return new Set([
    ...bundle.rhythms.map((item) => item.record_date),
    ...bundle.moods.map((item) => item.record_date),
    ...bundle.sleeps.map((item) => item.record_date),
    ...bundle.exercises.map((item) => item.record_date),
    ...bundle.nutritions.map((item) => item.record_date),
    ...bundle.focus.map((item) => item.record_date),
    ...bundle.faces.map((item) => item.record_date),
    ...bundle.healthMetrics.filter(hasHealthMetricEvidence).map((item) => item.record_date),
    ...(bundle.journal ?? [])
      .filter((item) => ["mood", "sleep", "sport", "food", "focus"].includes(item.category))
      .map((item) => item.recordDate),
  ].filter((date) => date >= startDate && date <= endDate)).size;
}

function hasHealthMetricEvidence(row: TrendBundle["healthMetrics"][number]) {
  if ([
    row.latest_heart_rate, row.resting_heart_rate, row.heart_rate_variability_sdnn,
    row.blood_oxygen, row.sleep_start_at, row.sleep_end_at, row.sleep_efficiency,
  ].some((value) => value !== null && value !== undefined && value !== "")) return true;
  if ((row.activity_coverage_hours ?? 0) > 0) return true;
  if ((row.activity_bins?.length ?? 0) > 0) return true;
  return Boolean(row.sleep_stage_minutes && Object.values(row.sleep_stage_minutes).some((value) => Number(value) > 0));
}
