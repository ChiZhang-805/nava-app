export const weeklyReportSourceChangedEvent = "nava:weekly-report-source-changed";

export type WeeklyReportSourceChange = {
  userId: string;
  recordDate?: string;
  source: "journal" | "record" | "health" | "profile";
};

export function emitWeeklyReportSourceChanged(detail: WeeklyReportSourceChange) {
  if (typeof window === "undefined" || !detail.userId) return;
  window.dispatchEvent(new CustomEvent<WeeklyReportSourceChange>(weeklyReportSourceChangedEvent, { detail }));
}
