export type DeepSeekUsage = {
  promptTokens: number;
  completionTokens: number;
  promptCacheHitTokens: number;
  promptCacheMissTokens: number;
};

export type DeepSeekStreamResult = {
  reply: string;
  finishReason: string | null;
  usage: DeepSeekUsage;
};

type ParsedDeepSeekEvent = {
  deltas: string[];
  finishReason?: string;
  usage?: DeepSeekUsage;
  error?: string;
  done: boolean;
};

const emptyUsage = (): DeepSeekUsage => ({
  promptTokens: 0,
  completionTokens: 0,
  promptCacheHitTokens: 0,
  promptCacheMissTokens: 0,
});

function numberValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function parseUsage(value: unknown): DeepSeekUsage | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const usage = value as Record<string, unknown>;
  return {
    promptTokens: numberValue(usage.prompt_tokens),
    completionTokens: numberValue(usage.completion_tokens),
    promptCacheHitTokens: numberValue(usage.prompt_cache_hit_tokens),
    promptCacheMissTokens: numberValue(usage.prompt_cache_miss_tokens),
  };
}

export function parseDeepSeekSseBlock(block: string): ParsedDeepSeekEvent | null {
  const dataLines = block.split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart());
  if (dataLines.length === 0) return null;
  const data = dataLines.join("\n").trim();
  if (!data) return null;
  if (data === "[DONE]") return { deltas: [], done: true };

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return { deltas: [], error: "AI 服务返回了无法解析的流式数据。", done: false };
  }
  const providerError = payload.error;
  if (providerError && typeof providerError === "object" && !Array.isArray(providerError)) {
    const message = (providerError as Record<string, unknown>).message;
    return { deltas: [], error: typeof message === "string" && message.trim() ? message : "AI 服务在生成回复时中断。", done: false };
  }

  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const deltas: string[] = [];
  let finishReason: string | undefined;
  for (const rawChoice of choices) {
    if (!rawChoice || typeof rawChoice !== "object" || Array.isArray(rawChoice)) continue;
    const choice = rawChoice as Record<string, unknown>;
    const delta = choice.delta;
    if (delta && typeof delta === "object" && !Array.isArray(delta)) {
      const content = (delta as Record<string, unknown>).content;
      if (typeof content === "string" && content) deltas.push(content);
    }
    if (typeof choice.finish_reason === "string" && choice.finish_reason) finishReason = choice.finish_reason;
  }
  const usage = parseUsage(payload.usage);
  return { deltas, ...(finishReason ? { finishReason } : {}), ...(usage ? { usage } : {}), done: false };
}

export function drainDeepSeekSseBuffer(buffer: string, flush = false) {
  const blocks = buffer.split(/\r?\n\r?\n/);
  let rest = blocks.pop() ?? "";
  if (flush && rest.trim()) {
    blocks.push(rest);
    rest = "";
  }
  return {
    events: blocks.map(parseDeepSeekSseBlock).filter((event): event is ParsedDeepSeekEvent => event !== null),
    rest,
  };
}

export async function consumeDeepSeekSse(
  response: Response,
  onDelta: (delta: string) => void | Promise<void>,
): Promise<DeepSeekStreamResult> {
  if (!response.body) throw new Error("AI 服务没有返回可读取的流。");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let reply = "";
  let finishReason: string | null = null;
  let usage = emptyUsage();
  let receivedDone = false;

  const accept = async (event: ParsedDeepSeekEvent) => {
    for (const delta of event.deltas) {
      reply += delta;
      await onDelta(delta);
    }
    if (event.finishReason) finishReason = event.finishReason;
    if (event.usage) usage = event.usage;
    if (event.done) receivedDone = true;
    if (event.error) throw new Error(event.error);
  };

  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    const drained = drainDeepSeekSseBuffer(buffer, done);
    buffer = drained.rest;
    for (const event of drained.events) await accept(event);
    if (done) break;
  }

  if (!receivedDone && !finishReason) throw new Error("AI 回复流意外结束，请重试。");
  return { reply, finishReason, usage };
}
