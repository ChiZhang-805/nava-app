export class AiProviderError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "AiProviderError";
    this.code = code;
    this.status = status;
  }
}

/** Bound envelopes before decoding; never expose provider bodies or reasoning. */
export async function readProviderJson(response: Response, maxBytes = 65_536): Promise<Record<string, unknown>> {
  const reader = response.body?.getReader();
  if (!reader) throw new AiProviderError("AI 未返回有效结果，请重试。", "provider_empty_response", 502);
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) throw new AiProviderError("AI 返回内容过长，请重试。", "provider_response_too_large", 502);
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const result = JSON.parse(new TextDecoder().decode(bytes));
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error();
    return result;
  } catch { throw new AiProviderError("AI 返回格式无效，请重试。", "provider_invalid_json", 502); }
}

export async function aiProviderHttpError(response: Response, lang: string = "zh") {
  // Some vendors return billing failures as 403. Inspect only a bounded code,
  // never echo their message, URLs, request payload, or credential fragments.
  let providerCode = "";
  try {
    const body = await readProviderJson(response, 16_384);
    const error = body.error && typeof body.error === "object" ? body.error as Record<string, unknown> : body;
    if (typeof error.code === "string") providerCode = error.code.slice(0, 120).toLowerCase();
  } catch { /* HTTP status remains usable when the body is absent or malformed. */ }
  return aiProviderStatusError(response.status, providerCode, lang);
}

export function aiProviderStatusError(status: number, providerCode = "", lang = "zh") {
  const zh = lang !== "en";
  if (status === 402 || /arrearage|insufficient[_ .-]?balance|credit_balance/.test(providerCode)) {
    return new AiProviderError(zh ? "AI 服务余额不足，请管理员充值后重试。" : "The AI service balance is insufficient. Ask the administrator to top up.", "provider_insufficient_balance", 503);
  }
  if (/allocationquota|quotaexhausted|quota_exceeded|insufficient[_ .-]?quota/.test(providerCode)) {
    return new AiProviderError(zh ? "AI 服务额度已用完，请管理员检查额度与计费设置。" : "The AI quota is exhausted. Ask the administrator to check quota and billing settings.", "provider_quota_exhausted", 503);
  }
  if (status === 401 || status === 403) {
    return new AiProviderError(zh ? "AI 服务鉴权或访问权限异常，请管理员检查配置。" : "AI authentication or access failed. Ask the administrator to check configuration.", "provider_access_denied", 502);
  }
  if (status === 429) return new AiProviderError(zh ? "AI 请求较多，请稍后重试。" : "Too many AI requests. Please retry shortly.", "provider_rate_limited", 429);
  if ([408, 504].includes(status)) return new AiProviderError(zh ? "AI 响应超时，请重试。" : "The AI response timed out. Please retry.", "provider_timeout", 504);
  return new AiProviderError(zh ? "AI 服务暂时不可用，请稍后重试。" : "The AI service is temporarily unavailable. Please retry.", status >= 500 ? "provider_unavailable" : "provider_request_rejected", 502);
}

export function completedProviderContent(payload: Record<string, unknown>, maxCharacters = 16_000) {
  const choice = Array.isArray(payload.choices) ? payload.choices[0] : null;
  if (choice?.finish_reason !== "stop") throw new AiProviderError("AI 返回不完整，请重试。", "provider_incomplete_response", 502);
  const content = choice?.message?.content;
  if (typeof content !== "string" || !content.trim() || content.length > maxCharacters) {
    throw new AiProviderError("AI 未返回有效内容，请重试。", "provider_invalid_content", 502);
  }
  return content;
}

export function chatVisionTokenBudget(imageCount: number) {
  // The contract permits 740 descriptive characters plus JSON per image.
  // Reserve room for Chinese tokenization and all four image IDs.
  return 512 + Math.min(4, Math.max(1, imageCount)) * 2048;
}
