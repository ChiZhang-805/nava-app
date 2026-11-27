export type AiSseEvent = { event: string; data: Record<string, unknown> };

export class AiStreamInterruptedError extends Error {
  readonly partialContent: string;

  constructor(message: string, partialContent: string) {
    super(message);
    this.name = "AiStreamInterruptedError";
    this.partialContent = partialContent;
  }
}

export function parseAiSseBlock(block: string): AiSseEvent | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }
  if (dataLines.length === 0) return null;
  try {
    return { event, data: JSON.parse(dataLines.join("\n")) as Record<string, unknown> };
  } catch {
    return null;
  }
}

/**
 * Pulls complete SSE events from a transport buffer. When the reader closes,
 * `flush` also parses a valid final event whose trailing blank line was removed
 * by a proxy or native web view.
 */
export function drainAiSseBuffer(buffer: string, flush = false) {
  const blocks = buffer.split(/\r?\n\r?\n/);
  let rest = blocks.pop() ?? "";
  if (flush && rest.trim()) {
    blocks.push(rest);
    rest = "";
  }
  return {
    events: blocks.map(parseAiSseBlock).filter((event): event is AiSseEvent => event !== null),
    rest,
  };
}
