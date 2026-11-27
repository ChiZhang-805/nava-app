import assert from "node:assert/strict";
import test from "node:test";
import { CHAT_TIME_GROUP_WINDOW_MS, formatChatTimeMarker, startsChatTimeGroup, startsChatTimeGroupAfter } from "../src/services/chatTimeGroups.ts";

test("chat time markers group consecutive messages within five minutes", () => {
  const base = new Date(2026, 10, 22, 22, 0).getTime();
  const items = [0, CHAT_TIME_GROUP_WINDOW_MS, CHAT_TIME_GROUP_WINDOW_MS + 1, CHAT_TIME_GROUP_WINDOW_MS * 2 + 2]
    .map((delta) => ({ created_at: new Date(base + delta).toISOString() }));
  assert.equal(startsChatTimeGroup(items, 0), true);
  assert.equal(startsChatTimeGroup(items, 1), false, "exactly five minutes stays in the same group");
  assert.equal(startsChatTimeGroup(items, 2), false, "grouping compares adjacent messages");
  assert.equal(startsChatTimeGroup(items, 3), true);
  assert.equal(startsChatTimeGroupAfter(items.slice(0, 1), new Date(base + CHAT_TIME_GROUP_WINDOW_MS).toISOString()), false);
});

test("chat time markers use familiar day labels", () => {
  const now = new Date(2026, 10, 22, 22, 42);
  assert.match(formatChatTimeMarker(new Date(2026, 10, 22, 22, 41).toISOString(), "zh", now), /^22:41$/);
  assert.match(formatChatTimeMarker(new Date(2026, 10, 21, 21, 5).toISOString(), "zh", now), /^昨天 21:05$/);
  assert.match(formatChatTimeMarker(new Date(2026, 10, 20, 20, 0).toISOString(), "zh", now), /11.*20.*20:00/);
});
