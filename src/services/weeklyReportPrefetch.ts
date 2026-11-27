import { naturalWeekDateRange, shiftDateISO } from "./date";
import { isDemoMode } from "./demo";
import { getTrends } from "./records";
import { healthReportSourceRevision, loadHealthAiReport } from "./healthReport";
import { loadProfile } from "./profile";
import { weeklyRecordedDateCount } from "./weeklyReportPrefetchPolicy";

export type WeeklyReportPrefetchResult = "generated" | "not-eligible" | "cancelled" | "demo";

export function recentPreparableWeekEnds(deviceDate: string, count = 6) {
  const latest = naturalWeekDateRange(new Date(`${deviceDate}T12:00:00`)).endDate;
  return Array.from({ length: Math.max(0, count) }, (_, index) => shiftDateISO(latest, -7 * index));
}

/**
 * Warms a persisted natural-week report. The ongoing week may be prepared once
 * it has five real recorded days, but the report UI continues to expose only
 * completed natural weeks.
 * The Edge function remains authoritative for eligibility and uses its source
 * fingerprint to reuse or invalidate the persisted result. No client conclusion
 * is synthesized when the account is ineligible or generation fails.
 */
export async function prefetchWeeklyAiReport(input: {
  userId: string;
  deviceDate: string;
  locale: "zh" | "en";
  endDate?: string;
  isCurrent?: () => boolean;
}): Promise<WeeklyReportPrefetchResult> {
  const [result] = await prefetchWeeklyAiReports({ ...input, endDates: [input.endDate ?? naturalWeekDateRange(new Date(`${input.deviceDate}T12:00:00`)).endDate] });
  return result ?? "not-eligible";
}

/** Loads a bounded trend window and fills only weeks with five real record days. */
export async function prefetchWeeklyAiReports(input: {
  userId: string;
  deviceDate: string;
  locale: "zh" | "en";
  endDates: string[];
  isCurrent?: () => boolean;
}): Promise<WeeklyReportPrefetchResult[]> {
  if (isDemoMode()) return input.endDates.map(() => "demo");
  const latestPreparableEnd = naturalWeekDateRange(new Date(`${input.deviceDate}T12:00:00`)).endDate;
  const endDates = [...new Set(input.endDates)]
    .filter((endDate) => endDate <= latestPreparableEnd)
    .sort();
  if (endDates.length === 0) return [];
  const latestEnd = endDates[endDates.length - 1];
  const [latestTrendBundle, profile] = await Promise.all([
    getTrends(input.userId, latestEnd),
    loadProfile(input.userId),
  ]);
  if (input.isCurrent && !input.isCurrent()) return endDates.map(() => "cancelled");
  const results: WeeklyReportPrefetchResult[] = [];
  for (const endDate of endDates) {
    if (input.isCurrent && !input.isCurrent()) {
      results.push("cancelled");
      continue;
    }
    const startDate = shiftDateISO(endDate, -6);
    const trendBundle = startDate >= shiftDateISO(latestEnd, -55)
      ? latestTrendBundle
      : await getTrends(input.userId, endDate);
    if (weeklyRecordedDateCount(trendBundle, startDate, endDate) < 5) {
      results.push("not-eligible");
      continue;
    }
    const sourceRevision = healthReportSourceRevision({ scope: "weekly", endDate, trendBundle, profile });
    if (!sourceRevision) {
      results.push("not-eligible");
      continue;
    }
    await loadHealthAiReport({ scope: "weekly", endDate, locale: input.locale, sourceRevision });
    results.push(input.isCurrent && !input.isCurrent() ? "cancelled" : "generated");
  }
  return results;
}
