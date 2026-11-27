import assert from "node:assert/strict";
import test from "node:test";
import { consumeDeepSeekSse, drainDeepSeekSseBuffer } from "../../backend/supabase/functions/ai-chat-reply/deepseek-stream.ts";

function chunkedResponse(chunks: Uint8Array[]) {
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  }), { headers: { "content-type": "text/event-stream" } });
}

test("DeepSeek SSE parser handles CRLF and a terminal event without a blank line", () => {
  const result = drainDeepSeekSseBuffer('data: {"choices":[{"delta":{"content":"你"}}]}\r\n\r\ndata: [DONE]', true);
  assert.equal(result.rest, "");
  assert.deepEqual(result.events.map((event) => event.done), [false, true]);
  assert.deepEqual(result.events[0].deltas, ["你"]);
});

test("DeepSeek SSE consumer preserves Chinese split across arbitrary byte boundaries and emits before done", async () => {
  const encoder = new TextEncoder();
  const payload = encoder.encode([
    'data: {"choices":[{"delta":{"content":"你好"},"finish_reason":null}]}\n\n',
    'data: {"choices":[{"delta":{"content":"呀"},"finish_reason":"stop"}],"usage":{"prompt_tokens":9,"completion_tokens":2,"prompt_cache_hit_tokens":7,"prompt_cache_miss_tokens":2}}\n\n',
    'data: [DONE]',
  ].join(""));
  const chunks = Array.from(payload, (byte) => Uint8Array.of(byte));
  const deltas: string[] = [];
  const result = await consumeDeepSeekSse(chunkedResponse(chunks), (delta) => deltas.push(delta));
  assert.deepEqual(deltas, ["你好", "呀"]);
  assert.equal(result.reply, "你好呀");
  assert.equal(result.finishReason, "stop");
  assert.deepEqual(result.usage, { promptTokens: 9, completionTokens: 2, promptCacheHitTokens: 7, promptCacheMissTokens: 2 });
});

test("DeepSeek SSE consumer reports provider errors after preserving prior deltas", async () => {
  const payload = new TextEncoder().encode([
    'data: {"choices":[{"delta":{"content":"已经收到"}}]}\n\n',
    'data: {"error":{"message":"upstream interrupted"}}\n\n',
  ].join(""));
  const deltas: string[] = [];
  await assert.rejects(() => consumeDeepSeekSse(chunkedResponse([payload]), (delta) => deltas.push(delta)), /upstream interrupted/);
  assert.deepEqual(deltas, ["已经收到"]);
});

test("DeepSeek SSE consumer surfaces an aborted transport after delivering queued text", async () => {
  let pullCount = 0;
  const response = new Response(new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pullCount++ === 0) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"先保留"}}]}\n\n'));
      } else controller.error(new DOMException("Aborted", "AbortError"));
    },
  }), { headers: { "content-type": "text/event-stream" } });
  const deltas: string[] = [];
  await assert.rejects(() => consumeDeepSeekSse(response, (delta) => deltas.push(delta)), { name: "AbortError" });
  assert.deepEqual(deltas, ["先保留"]);
});
