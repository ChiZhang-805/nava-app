import assert from "node:assert/strict";
import test from "node:test";
import { authenticatedFunctionError } from "../src/services/aiFunctionError.ts";

test("vision and text callers retain the server's failure type instead of a generic HTTP error", async () => {
  const context = new Response(JSON.stringify({ error: "AI 服务余额不足，请管理员充值后重试。", code: "provider_insufficient_balance" }), { status: 503 });
  const error = await authenticatedFunctionError({ message: "Edge Function returned a non-2xx status", context });
  assert.equal((error as Error & { code: string }).code, "provider_insufficient_balance");
  assert.match(error.message, /余额不足/);
  assert.equal(context.bodyUsed, false);
});

test("non-JSON transport failures retain their actual error", async () => {
  const original = Object.assign(new Error("Network offline"), { context: new Response("not json") });
  assert.equal(await authenticatedFunctionError(original), original);
});
