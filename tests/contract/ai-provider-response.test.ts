import assert from "node:assert/strict";
import test from "node:test";
import { aiProviderHttpError, completedProviderContent, readProviderJson, chatVisionTokenBudget } from "../../backend/supabase/functions/_shared/ai-provider-response.ts";

for (const [status, providerCode, expected] of [
  [401, "InvalidApiKey", "provider_access_denied"],
  [403, "Arrearage", "provider_insufficient_balance"],
  [403, "QuotaExhausted", "provider_quota_exhausted"],
  [403, "AllocationQuota.FreeTierOnly", "provider_quota_exhausted"],
  [429, "insufficient_quota", "provider_quota_exhausted"],
  [403, "AccessDenied", "provider_access_denied"],
  [402, "", "provider_insufficient_balance"],
  [429, "", "provider_rate_limited"],
  [408, "", "provider_timeout"],
  [504, "", "provider_timeout"],
  [503, "", "provider_unavailable"],
  [400, "", "provider_request_rejected"],
] as const) test(`provider ${status}/${providerCode} has safe classification`, async () => {
  const response = new Response(JSON.stringify({ error: { code: providerCode, message: "PRIVATE_PROVIDER_DETAIL_DO_NOT_ECHO" } }), { status });
  const result = await aiProviderHttpError(response);
  assert.equal(result.code, expected);
  assert(!result.message.includes("PRIVATE_PROVIDER"));
  assert(![401, 403].includes(result.status), "upstream auth failures must not look like expired app login");
});

test("oversized error bodies cannot override status or expose provider detail", async () => {
  const result = await aiProviderHttpError(new Response("x".repeat(20_000), { status: 402 }));
  assert.equal(result.code, "provider_insufficient_balance");
});

test("provider envelope reader enforces byte limit and releases the stream", async () => {
  const response = new Response("界".repeat(20));
  await assert.rejects(readProviderJson(response, 32), { code: "provider_response_too_large" });
  assert.equal(response.body?.locked, false);
});

test("truncated, empty and oversized completions are rejected without accepting partial JSON", () => {
  for (const finish_reason of ["length", "content_filter", null]) assert.throws(() => completedProviderContent({ choices: [{ finish_reason, message: { content: "{}" } }] }), { code: "provider_incomplete_response" });
  for (const content of ["", " ", null, "x".repeat(51)]) assert.throws(() => completedProviderContent({ choices: [{ finish_reason: "stop", message: { content } }] }, 50), { code: "provider_invalid_content" });
  assert.equal(completedProviderContent({ choices: [{ finish_reason: "stop", message: { content: "{}" } }] }), "{}");
});

test("image output budgets scale with one to four images and stay capped", () => {
  assert.equal(chatVisionTokenBudget(1), 2560);
  assert.equal(chatVisionTokenBudget(4), 8704);
  assert.equal(chatVisionTokenBudget(20), chatVisionTokenBudget(4));
  assert(chatVisionTokenBudget(4) > 4 * 740, "descriptions plus JSON cannot share the former 800-token cap");
});
