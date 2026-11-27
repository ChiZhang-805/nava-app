import assert from "node:assert/strict";
import test from "node:test";
import {
  edgeBackProgress,
  resolveGestureIntent,
  shouldCompleteEdgeBack,
} from "../src/services/navigationGestures.ts";

test("navigation scrub waits for intent and rejects vertical scrolling", () => {
  assert.equal(resolveGestureIntent(4, 3), "pending");
  assert.equal(resolveGestureIntent(18, 4), "horizontal");
  assert.equal(resolveGestureIntent(7, 18), "vertical");
});

test("edge back progress is bounded", () => {
  assert.equal(edgeBackProgress(-20, 390), 0);
  assert.ok(edgeBackProgress(90, 390) > 0.4);
  assert.equal(edgeBackProgress(900, 390), 1);
});

test("edge back accepts a deliberate distance or fast flick", () => {
  assert.equal(shouldCompleteEdgeBack(94, 8, 420, 390), true);
  assert.equal(shouldCompleteEdgeBack(52, 5, 80, 390), true);
  assert.equal(shouldCompleteEdgeBack(38, 3, 60, 390), false);
  assert.equal(shouldCompleteEdgeBack(110, 95, 300, 390), false);
});

