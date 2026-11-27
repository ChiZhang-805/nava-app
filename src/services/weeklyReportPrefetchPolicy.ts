import type { TrendBundle } from "../types";

export function weeklyRecordedDateCount(bundle: TrendBundle | null, startDate: string, endDate: string) {
  if (!bundle) return 0;
  return new Set([
    ...bundle.moods.map((item) => item.record_date),
    ...bundle.sleeps.map((item) => item.record_date),
    ...bundle.exercises.map((item) => item.record_date),
    ...bundle.nutritions.map((item) => item.record_date),
    ...bundle.focus.map((item) => item.record_date),
    ...bundle.faces.map((item) => item.record_date),
    ...(bundle.journal ?? []).map((item) => item.recordDate),
  ].filter((date) => date >= startDate && date <= endDate)).size;
}
