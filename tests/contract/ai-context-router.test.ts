import assert from "node:assert/strict";
import test from "node:test";
import { buildDeterministicRoute, normalizeModelRoute, fallbackRoute, needsExplanation } from "../../backend/supabase/functions/ai-chat-reply/router.ts";
import { buildSystemPrompt } from "../../backend/supabase/functions/ai-chat-reply/prompt.ts";

test("explicit multi-record messages route without another model call", () => {
  const route = buildDeterministicRoute("我今天睡了3小时，还跑了30分钟，吃了两个鸡蛋和五片面包", "multi", {
    records: [
      { dataType: "sleep", extractedData: { sleepDurationMinutes: 180 } },
      { dataType: "exercise", extractedData: { exerciseMinutes: 30 } },
      { dataType: "nutrition", extractedData: { totalCalories: 515 } },
    ],
  });
  assert.deepEqual(route?.domains, ["sleep", "exercise", "nutrition"]);
  assert.equal(route?.intent, "record");
  assert.equal(route?.source, "deterministic");
});

test("model routes are bounded to three supported domains and safe lookbacks", () => {
  const route = normalizeModelRoute({
    intent: "advice",
    domains: ["sleep", "mood", "nutrition", "unknown", "exercise"],
    lookbackDays: 23,
    complexity: "complex",
  });
  assert.deepEqual(route.domains, ["sleep", "mood", "nutrition"]);
  assert.equal(route.lookbackDays, 14);
  assert.equal(route.complexity, "complex");
});

test("health messages use a seven-day baseline unless an exact shorter window is requested", () => {
  assert.equal(buildDeterministicRoute("我今天睡了5小时")?.lookbackDays, 7);
  assert.equal(buildDeterministicRoute("看一下我近3天的睡眠")?.lookbackDays, 3);
  assert.equal(buildDeterministicRoute("结合过去六天的运动数据评价")?.lookbackDays, 6);
  assert.equal(buildDeterministicRoute("只看今天的情绪，不要对比历史")?.lookbackDays, 1);
});

test("reminder wording alone does not retrieve sleep history", () => {
  for (const message of ["明天提醒我交作业", "不要提醒我明天开会", "提醒我带钥匙"]) {
    assert.equal(buildDeterministicRoute(message, "todo", { title: "带钥匙" }), null);
  }
  assert.deepEqual(buildDeterministicRoute("提醒我今晚早点睡")?.domains, ["sleep"]);
  assert.deepEqual(buildDeterministicRoute("早上七点醒了")?.domains, ["sleep"]);
});

test("short requests for explanation may expand without making casual support verbose", () => {
  assert.equal(buildDeterministicRoute("解释一下为什么睡眠影响专注")?.complexity, "complex");
  assert.equal(fallbackRoute("Explain this in detail")?.complexity, "complex");
  assert.equal(buildDeterministicRoute("今天有点难过")?.complexity, "simple");
  assert.equal(needsExplanation("OKK"), false);
});

test("urgent warning signals bypass history classification and preserve room for safety guidance", () => {
  for (const message of ["我胸口很痛，还喘不上气，现在应该怎么办？", "I have chest pain and can't breathe", "我服药过量了", "我想伤害自己"]) {
    const route = buildDeterministicRoute(message);
    assert.equal(route?.complexity, "complex");
    assert.equal(route?.intent, "advice");
    assert.deepEqual(route?.domains, []);
    assert.equal(route?.source, "deterministic");
  }
});

test("known stickers never trigger health retrieval or record routing", () => {
  for (const id of ["rest", "sleepy", "tired", "water", "meal", "sad"]) {
    const route = buildDeterministicRoute(`[nava-sticker:${id}]`, "sleep", { minutes: 420 });
    assert.equal(route?.intent, "smalltalk");
    assert.deepEqual(route?.domains, []);
    assert.equal(route?.complexity, "simple");
  }
  assert.equal(buildDeterministicRoute("[nava-sticker:not-known]"), null);
});

test("casual slang does not invent a record or hide an explicit health concern", () => {
  for (const message of ["OKK", "XSWL!"]) {
    assert.equal(buildDeterministicRoute(message)?.intent, "smalltalk");
    assert.deepEqual(buildDeterministicRoute(message)?.domains, []);
  }
  assert.equal(buildDeterministicRoute("啊啊啊我和crush在一起了"), null);
  assert.deepEqual(fallbackRoute("啊啊啊我和crush在一起了").domains, []);
  assert.deepEqual(buildDeterministicRoute("和crush聊天到很晚，睡了三小时")?.domains, ["sleep"]);
});

test("system prompt includes only route-relevant profile variables and records", () => {
  const route = {
    intent: "advice",
    domains: ["sleep"],
    lookbackDays: 7,
    complexity: "simple",
    source: "deterministic",
  } as const;
  const prompt = buildSystemPrompt("zh", {
    profile: {
      personalizationAllowed: true,
      ageGroup: "18_24",
      occupation: "student",
      sleepDuration: "6_7h",
      exerciseDuration: "4_7h",
      dietPreferences: ["high_protein"],
    },
    healthDataAllowed: true,
    window: { startDate: "2026-08-24", endDate: "2026-08-30", days: 7 },
    recent: {
      sleep: [{ date: "2026-08-27", minutes: 365 }],
    },
  }, route);
  assert.match(prompt, /年龄段=18–24 岁/);
  assert.match(prompt, /身份=学生/);
  assert.match(prompt, /通常睡眠=6–7 小时/);
  assert.doesNotMatch(prompt, /通常运动=/);
  assert.doesNotMatch(prompt, /饮食=/);
  assert.match(prompt, /2026-08-27/);
  assert.match(prompt, /2026-08-24/);
  assert.match(prompt, /至少体现一个真实的数值、比较或变化/);
  assert.match(prompt, /轻二次元/);
  assert.match(prompt, /语气示例由本轮独立筛选/);
});
