import assert from "node:assert/strict";
import test from "node:test";
import { drainAiSseBuffer } from "../src/services/aiStream.ts";

test("SSE parser keeps partial chunks and parses the final unterminated event", () => {
  const first = drainAiSseBuffer('event: done\ndata: {"reply":"陪你看看今天的状态');
  assert.equal(first.events.length, 0);
  const final = drainAiSseBuffer(`${first.rest}。"}`, true);
  assert.equal(final.rest, "");
  assert.deepEqual(final.events, [{ event: "done", data: { reply: "陪你看看今天的状态。" } }]);
});

test("SSE parser handles comments and multiple terminated events", () => {
  const result = drainAiSseBuffer(': connected\n\nevent: delta\ndata: {"text":"你"}\n\nevent: done\ndata: {"reply":"你好"}\n\n');
  assert.equal(result.events.length, 2);
  assert.deepEqual(result.events.map((event) => event.event), ["delta", "done"]);
  assert.equal(result.rest, "");
});
