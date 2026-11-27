export function cleanCompactBullet(value: unknown, lang: "zh" | "en") {
  const cleaned = typeof value === "string"
    ? value.replace(/^\s*(?:[-•·]|\d+[.、)])\s*/u, "").replace(/\s+/g, " ").trim()
    : "";
  if (lang === "en") {
    const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
    if (wordCount >= 2 && wordCount <= 4 && cleaned.length <= 28) return cleaned;
    return "";
  }
  if (Array.from(cleaned).length === 7 && /^\p{Script=Han}{7}$/u.test(cleaned)) return cleaned;
  return "";
}

