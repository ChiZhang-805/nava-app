import assert from "node:assert/strict";
import test from "node:test";
import { journalOutput } from "../../backend/supabase/functions/journal-assistant/output.ts";

test("record runs reject wrong shapes and invalid numeric values before persistence", () => {
  for (const value of [[], null, { wrong: true }, { fields: [] }, { fields: { calories: "many" } }, { fields: { calories: 16000 } }]) {
    assert.throws(() => journalOutput(value, "food", "extract", false), /字段无效/);
  }
  assert.deepEqual(journalOutput({ fields: { calories: null, foods: "米饭", diagnosis: "not allowed" } }, "food", "extract", false), { fields: { foods: "米饭" }, warnings: [], estimated: false });
});

test("valid optional catalog fields survive a round trip across all six categories", () => {
  const cases = {
    mood: { mood: "开心", reason: "完成任务", notes: "记录", intensity: 8, reasonTags: ["学习"] },
    food: { meal: "午餐", foods: "米饭", portion: "一碗", mealTime: "12:00", selfAssessment: "一般", notes: "记录", calories: 200, protein: 5, carbs: 40, fat: 2 },
    sport: { activity: "跑步", durationMinutes: 30, notes: "记录", intensity: "适中", recovery: "有点累", startTime: "20:00", endTime: "20:30", steps: 8000 },
    sleep: { bedtime: "23:00", wakeTime: "07:00", quality: "精神好", notes: "记录" },
    face: { feeling: "精神好", eyeArea: "自然", skinAppearance: "有泛红", captureMode: "素颜", notes: "记录" },
    focus: { task: "阅读", durationMinutes: 25, notes: "一章" },
  };
  for (const category of Object.keys(cases) as Array<keyof typeof cases>) assert.deepEqual(journalOutput({ fields: cases[category] }, category, "extract", false).fields, cases[category]);
  assert.throws(() => journalOutput({ fields: { durationMinutes: 0 } }, "focus", "extract", false));
  assert.throws(() => journalOutput({ fields: { durationMinutes: 0 } }, "sport", "extract", false));
});

test("image drafts cannot persist inferred subjective fields or meal time", () => {
  assert.deepEqual(journalOutput({ fields: { eyeArea: "光线偏暗", feeling: "不开心", notes: "invented" } }, "face", undefined, true), { fields: { eyeArea: "光线偏暗" }, warnings: [], estimated: false });
  const food = journalOutput({ fields: { foods: "米饭", meal: "早餐", mealTime: "08:00", calories: 250 } }, "food", undefined, true);
  assert.deepEqual(food.fields, { foods: "米饭", calories: 250 });
});

test("text-only mood observations retain explicit uncertainty and require confirmation", () => {
  const result = journalOutput({ fields: { mood: "可能失落" }, emotion: { basis: "inferred", evidence: "白忙一天", acousticEvidence: "fictional audio", needsConfirmation: false } }, "mood", "extract", false);
  assert.deepEqual(result.emotion, { basis: "inferred", evidence: "白忙一天", acousticEvidence: "", needsConfirmation: true });
});
