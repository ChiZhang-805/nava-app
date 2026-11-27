export type CompactSummary = [string, string, string, string];
export type WeeklyCompactSummary = [string, string, string, string, string];

const weeklyDanglingEnding = /(?:且|与|但|而|并|或|的|较|向|对|为|在|于|从|将|仍|更|未|不|连|呈|有|需|要|可|应|后|中|上|下|移)$/u;

export function validCompactReportBullet(value: string, locale: "zh" | "en", weekly = false) {
  const cleaned = value.trim();
  if (locale === "en") {
    const words = cleaned.split(/\s+/).filter(Boolean).length;
    return words >= 2 && words <= 4 && cleaned.length <= 28;
  }
  if (!weekly) return /^\p{Script=Han}{7}$/u.test(cleaned);
  return /^\p{Script=Han}{14}$/u.test(cleaned) && !weeklyDanglingEnding.test(cleaned);
}
