import assert from "node:assert/strict";
import test from "node:test";
import { cleanCompactBullet } from "../../backend/supabase/functions/_shared/diet-summary.ts";

test("diet summaries preserve complete valid text and never truncate a longer thought", () => {
  assert.equal(cleanCompactBullet("饮食记录尚不足", "zh"), "饮食记录尚不足");
  assert.equal(cleanCompactBullet("饮食记录尚不足以支持趋势判断", "zh"), "");
  assert.equal(cleanCompactBullet("饮食记录尚不足。", "zh"), "");
  assert.equal(cleanCompactBullet("记录不足", "zh"), "");
  assert.equal(cleanCompactBullet("Meals remain consistent", "en"), "Meals remain consistent");
  assert.equal(cleanCompactBullet("Meals remain consistent across the entire week", "en"), "");
  assert.equal(cleanCompactBullet(undefined, "zh"), "");
});
