import test from "node:test";
import assert from "node:assert/strict";
import { HOME_PULL_THRESHOLD, motionName, pullVisualDistance, resistedSheetOffset, sheetDismissProgress, shouldDismissSheet } from "../src/services/appleMotion.ts";

test("sheet movement stays attached while resisting overdrag", () => {
  assert.equal(resistedSheetOffset(80, 800), 80);
  assert.ok(resistedSheetOffset(-100, 800) > -40);
  assert.ok(resistedSheetOffset(900, 800) < 900);
});

test("sheet dismisses by either distance or an intentional flick", () => {
  assert.equal(shouldDismissSheet(130, .1, 800), true);
  assert.equal(shouldDismissSheet(34, .8, 800), true);
  assert.equal(shouldDismissSheet(24, .9, 800), false);
});

test("progress and pull resistance stay bounded", () => {
  assert.equal(sheetDismissProgress(-10, 800), 0);
  assert.equal(sheetDismissProgress(999, 800), 1);
  assert.ok(pullVisualDistance(HOME_PULL_THRESHOLD) > 45);
  assert.equal(pullVisualDistance(1000), 104);
});

test("CSS transition names are stable", () => {
  assert.equal(motionName("shop", "a/b c"), "shop-a-b-c");
});
