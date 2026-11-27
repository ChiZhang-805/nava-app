import type { TrendBundle } from "../types";

type ActivityKind = "mood" | "food" | "sleep" | "sport" | "focus" | "face";
type CalendarActivityInput = Omit<CalendarActivity, "start" | "end" | "minutes" | "photoPath"> & {
  start?: unknown;
  end?: unknown;
  minutes?: unknown;
  photoPath?: unknown;
  fallbackTime?: unknown;
};

export type CalendarActivity = {
  id: string;
  kind: ActivityKind;
  title: string;
  detail: string;
  start: string;
  end: string | null;
  minutes: number | null;
  photoPath: string | null;
};

const labels = {
  mood: ["心情记录", "Mood"],
  food: ["饮食记录", "Meal"],
  sleep: ["睡眠", "Sleep"],
  sport: ["运动", "Activity"],
  focus: ["专注", "Focus"],
  face: ["面部记录", "Face"],
} as const;
const mealLabels = {
  breakfast: ["早餐", "Breakfast"],
  lunch: ["午餐", "Lunch"],
  dinner: ["晚餐", "Dinner"],
  pantry: ["加餐", "Snack"],
} as const;

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const minutes = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : null;

/** Remove fixture provenance and internal QA copy before a record reaches the user timeline. */
export function publicRecordDetail(value: unknown) {
  return text(value)
    .replace(/\[?模拟(?:测试|记录|补记|数据|测量)?\]?\s*[:：]?\s*/gu, "")
    .replace(/供内部长期记录与界面联调使用\s*[；;，,。.]*/gu, "")
    .replace(/不是设备测量或医疗判断\s*[；;，,。.]*/gu, "")
    .replace(/(?:^|[。；;])\s*仅用于(?:内部|界面|测试)[^。；;]*[。；;]?/gu, "")
    .replace(/^[\s；;，,。.:：·-]+|[\s；;，,。.:：·-]+$/gu, "")
    .trim();
}

export function activityTime(value: unknown): string | null {
  const raw = text(value);
  if (/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(raw)) return raw.slice(0, 5);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(raw)) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function calendarWeek(date: string) {
  const [year, month, dayOfMonth] = date.split("-").map(Number);
  const current = new Date(year, month - 1, dayOfMonth, 12);
  const offset = (current.getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(year, month - 1, dayOfMonth - offset + index, 12);
    return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  });
}

function signature(activity: CalendarActivity) {
  return [activity.kind, activity.start, activity.end ?? "", activity.minutes ?? ""].join("|");
}

/**
 * Build one public timeline from journal and legacy tables. Explicit event times
 * take priority; otherwise the save/update time is the completion time shown to
 * the user. Duplicate copies of the same event are collapsed.
 */
export function calendarActivities(bundle: TrendBundle | null, date: string, locale: "zh" | "en"): CalendarActivity[] {
  if (!bundle) return [];
  const zh = locale === "zh";
  const activities: CalendarActivity[] = [];
  const add = (activity: CalendarActivityInput) => {
    const start = activityTime(activity.start) ?? activityTime(activity.fallbackTime);
    if (!start) return;
    activities.push({
      id: activity.id,
      kind: activity.kind,
      title: publicRecordDetail(activity.title) || labels[activity.kind][zh ? 0 : 1],
      detail: publicRecordDetail(activity.detail),
      start,
      end: activityTime(activity.end),
      minutes: minutes(activity.minutes),
      photoPath: text(activity.photoPath) || null,
    });
  };

  for (const record of bundle.sleeps.filter((item) => item.record_date === date)) {
    add({ id: `sleep-${record.id}`, kind: "sleep", title: labels.sleep[zh ? 0 : 1], detail: record.self_note ?? "", start: record.sleep_start, end: record.sleep_end, minutes: record.sleep_duration_minutes, photoPath: null, fallbackTime: record.updated_at ?? record.created_at });
  }
  for (const record of bundle.focus.filter((item) => item.record_date === date)) {
    add({ id: `focus-${record.id}`, kind: "focus", title: labels.focus[zh ? 0 : 1], detail: record.note ?? "", start: record.started_at, end: record.ended_at, minutes: record.total_minutes, photoPath: null, fallbackTime: record.ended_at ?? record.updated_at ?? record.created_at });
  }
  for (const record of bundle.exercises.filter((item) => item.record_date === date)) {
    add({ id: `sport-${record.id}`, kind: "sport", title: labels.sport[zh ? 0 : 1], detail: record.self_note ?? "", minutes: record.exercise_minutes, photoPath: null, fallbackTime: record.updated_at ?? record.created_at });
  }
  for (const record of bundle.moods.filter((item) => item.record_date === date)) {
    add({ id: `mood-${record.id}`, kind: "mood", title: labels.mood[zh ? 0 : 1], detail: record.diary_content ?? "", photoPath: null, fallbackTime: record.updated_at ?? record.created_at });
  }
  for (const record of bundle.faces.filter((item) => item.record_date === date)) {
    add({ id: `face-${record.id}`, kind: "face", title: labels.face[zh ? 0 : 1], detail: "", photoPath: null, fallbackTime: record.updated_at ?? record.created_at });
  }
  for (const record of bundle.nutritions.filter((item) => item.record_date === date)) {
    let added = false;
    for (const meal of ["breakfast", "lunch", "dinner", "pantry"] as const) {
      const items = record[`${meal}_items`] ?? [];
      const savedAt = record[`${meal}_time`];
      const photoPath = meal === "pantry" ? null : record[`${meal}_photo_url`];
      if (items.length || savedAt || photoPath) {
        added = true;
        add({
          id: `food-${record.id}-${meal}`,
          kind: "food",
          title: mealLabels[meal][zh ? 0 : 1],
          detail: items.map((item) => item.name).filter(Boolean).join("、"),
          start: savedAt,
          fallbackTime: record.updated_at ?? record.created_at,
          photoPath,
        });
      }
    }
    if (!added) add({ id: `food-${record.id}`, kind: "food", title: labels.food[zh ? 0 : 1], detail: "", photoPath: null, fallbackTime: record.updated_at ?? record.created_at });
  }

  for (const record of (bundle.journal ?? []).filter((item) => item.recordDate === date)) {
    const data = record.data;
    const kind = record.category;
    const title = text(data.task) || text(data.activity) || (kind === "food" ? text(data.meal) : "") || labels[kind][zh ? 0 : 1];
    const foods = Array.isArray(data.foods)
      ? data.foods.map((item) => typeof item === "string" ? item : text((item as { name?: unknown })?.name)).filter(Boolean).join("、")
      : text(data.foods);
    add({
      id: `journal-${record.id}`,
      kind,
      title,
      detail: foods || text(data.notes) || text(data.reason) || text(data.feeling),
      start: kind === "sleep" ? data.bedtime : kind === "food" ? data.mealTime : kind === "focus" ? record.focus?.startedAt ?? data.startedAt : data.startTime,
      end: kind === "sleep" ? data.wakeTime : kind === "focus" ? record.focus?.endedAt ?? data.endedAt : data.endTime,
      minutes: data.durationMinutes,
      photoPath: kind === "food" ? record.mediaPath : null,
      fallbackTime: record.updatedAt ?? record.createdAt,
    });
  }

  const unique = new Map<string, CalendarActivity>();
  for (const activity of activities.sort((left, right) => left.start.localeCompare(right.start) || left.id.localeCompare(right.id))) {
    const key = signature(activity);
    const existing = unique.get(key);
    if (!existing) unique.set(key, activity);
    else unique.set(key, { ...existing, detail: existing.detail || activity.detail, photoPath: existing.photoPath || activity.photoPath });
  }
  return [...unique.values()];
}
