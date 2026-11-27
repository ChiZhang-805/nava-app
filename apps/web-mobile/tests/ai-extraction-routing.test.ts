import assert from "node:assert/strict";
import test from "node:test";
import { shouldExtractHealthData } from "../src/services/aiExtractionRouting.ts";

test("ordinary chat bypasses record extraction while record-like messages keep confirmation support", () => {
  for (const message of ["你好呀", "今天吃什么好？", "为什么最近总觉得累？", "给我解释一下睡眠节律"]) {
    assert.equal(shouldExtractHealthData(message), false, message);
  }
  for (const message of ["帮我记一下昨晚睡了7小时", "我刚刚吃了番茄炒蛋", "今天跑了3公里", "今天心情有点难过"]) {
    assert.equal(shouldExtractHealthData(message), true, message);
  }
});
