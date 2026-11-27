export const CHAT_TIME_GROUP_WINDOW_MS = 5 * 60 * 1000;

type TimedChatItem = { created_at: string };

function timestamp(value: string) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** WeChat-style grouping: a new centered marker starts only after a gap over five minutes. */
export function startsChatTimeGroup(items: readonly TimedChatItem[], index: number) {
  if (index <= 0) return index === 0;
  const current = timestamp(items[index]?.created_at ?? "");
  const previous = timestamp(items[index - 1]?.created_at ?? "");
  if (current == null || previous == null) return true;
  return current - previous > CHAT_TIME_GROUP_WINDOW_MS;
}

export function startsChatTimeGroupAfter(items: readonly TimedChatItem[], createdAt: string) {
  if (items.length === 0) return true;
  const current = timestamp(createdAt);
  const previous = timestamp(items[items.length - 1]?.created_at ?? "");
  if (current == null || previous == null) return true;
  return current - previous > CHAT_TIME_GROUP_WINDOW_MS;
}

function calendarDay(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

export function formatChatTimeMarker(value: string, locale: "zh" | "en", now = new Date()) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const time = date.toLocaleTimeString(locale === "zh" ? "zh-CN" : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const days = calendarDay(now) - calendarDay(date);
  if (days === 0) return time;
  if (days === 1) return `${locale === "zh" ? "昨天" : "Yesterday"} ${time}`;
  const dateText = date.toLocaleDateString(locale === "zh" ? "zh-CN" : "en-US", {
    month: "numeric",
    day: "numeric",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" as const } : {}),
  });
  return `${dateText} ${time}`;
}
