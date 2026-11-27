type Category = "mood" | "food" | "focus" | "sport" | "sleep" | "face";
const fields: Record<Category, string[]> = {
  mood: ["mood", "reason", "intensity", "reasonTags", "notes"],
  food: ["meal", "foods", "portion", "mealTime", "selfAssessment", "notes", "calories", "protein", "carbs", "fat"],
  focus: ["task", "durationMinutes", "notes"],
  sport: ["activity", "durationMinutes", "notes", "intensity", "recovery", "startTime", "endTime", "steps"],
  sleep: ["bedtime", "wakeTime", "quality", "notes"],
  face: ["feeling", "eyeArea", "skinAppearance", "captureMode", "notes"],
};
const record = (value: unknown): Record<string, unknown> | null => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const invalid = () => new Error("AI 返回的记录字段无效，请重试。");

/** Validate drafts before storing an AI run; this never saves a health record. */
export function journalOutput(value: unknown, category: Category, task: unknown, vision: boolean) {
  const body = record(value);
  if (!body) throw invalid();
  if (task === "estimate") {
    if (category !== "focus" || typeof body.minutes !== "number" || !Number.isFinite(body.minutes) || body.minutes < 1 || body.minutes > 480 || typeof body.reason !== "string" || body.reason.length > 160) throw invalid();
    return { minutes: body.minutes, reason: body.reason };
  }
  // Older clients also return fields. Other JSON actions (review/translation)
  // keep their existing object contracts and client validation.
  if (task !== "extract" && !vision && !Object.hasOwn(body, "fields")) return body;
  const source = record(body.fields) ?? (fields[category].some(key => Object.hasOwn(body, key)) ? body : null);
  if (!source) throw invalid();
  const safe: Record<string, unknown> = {};
  for (const key of fields[category]) {
    const item = source[key];
    if (item == null || item === "") continue;
    if (key === "reasonTags") {
      if (!Array.isArray(item) || item.length > 6 || item.some(tag => !["学习", "工作", "社交", "家庭", "身体", "其他"].includes(String(tag)))) throw invalid();
    } else if (["durationMinutes", "calories", "protein", "carbs", "fat", "steps"].includes(key) || (category === "mood" && key === "intensity")) {
      const limit = key === "steps" ? 200000 : key === "intensity" ? 10 : key === "calories" ? 15000 : key === "durationMinutes" ? (category === "sport" ? 1440 : 720) : 2000;
      const min = key === "intensity" ? 1 : key === "durationMinutes" ? (category === "sport" ? .01 : .1) : 0;
      if (typeof item !== "number" || !Number.isFinite(item) || item < min || item > limit || (key === "steps" && !Number.isInteger(item))) throw invalid();
    } else if (typeof item !== "string" || item.length > 240) throw invalid();
    safe[key] = item;
  }
  if (vision) {
    delete safe.notes;
    if (category === "face") delete safe.feeling;
    if (category === "food") { delete safe.meal; delete safe.mealTime; delete safe.selfAssessment; }
  }
  if (body.warnings != null && (!Array.isArray(body.warnings) || body.warnings.length > 4 || body.warnings.some(item => typeof item !== "string" || item.length > 240))) throw invalid();
  const output: Record<string, unknown> = { fields: safe, warnings: body.warnings ?? [], estimated: body.estimated === true || category === "food" && (vision || ["calories", "protein", "carbs", "fat"].some(key => safe[key] != null)) };
  if (category === "mood") {
    const emotion = record(body.emotion);
    if (emotion) {
      if (!["explicit", "inferred", "uncertain"].includes(String(emotion.basis)) || typeof emotion.evidence !== "string" || emotion.evidence.length > 240) throw invalid();
      output.emotion = { basis: emotion.basis, evidence: emotion.evidence, acousticEvidence: "", needsConfirmation: true };
    }
  }
  return output;
}
