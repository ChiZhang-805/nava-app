/** Presentation receipt only. Rewards and saved records remain server-owned. */
type SavedRecord = { id: string; category: string; createdAt: string; recordDate?: string; version?: number };
type ReceiptStorage = Pick<Storage, 'getItem' | 'setItem'>;
const categories = new Set(['mood', 'food', 'sport', 'focus', 'sleep', 'face']);
export const journalCompletionSceneIds = ['02', '03', '04', '05', '06', '07', '08', '09'] as const;

function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function recordDay(record: SavedRecord): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(record.recordDate ?? '')) return record.recordDate!;
  const date = new Date(record.createdAt);
  return Number.isFinite(date.getTime()) ? localDay(date) : null;
}

/** Stable per account/day so a remount cannot visibly reroll the artwork. */
export function journalCompletionSceneForDay(userId: string, now = new Date()): typeof journalCompletionSceneIds[number] {
  const source = `${userId}:${localDay(now)}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return journalCompletionSceneIds[(hash >>> 0) % journalCompletionSceneIds.length];
}

/** Call only with the acknowledged save result. The sixth distinct NEW journal
 * category for today may claim one presentation; edits, duplicate categories,
 * replays and failed saves cannot. An unavailable store suppresses only the
 * optional presentation, never the actual save. */
export function claimJournalDailyCompletion(
  userId: string,
  saved: SavedRecord,
  previous: readonly SavedRecord[],
  now = new Date(),
  storage?: ReceiptStorage,
): boolean {
  if (!userId || !saved.id || !categories.has(saved.category) || saved.version !== 1 || !Number.isFinite(now.getTime())) return false;
  const day = localDay(now);
  if (recordDay(saved) !== day || previous.some(record => record.id === saved.id)) return false;
  const completedBefore = new Set(previous
    .filter(record => categories.has(record.category) && recordDay(record) === day)
    .map(record => record.category));
  if (completedBefore.size !== categories.size - 1 || completedBefore.has(saved.category)) return false;
  try {
    const receipts = storage ?? window.localStorage;
    const key = `nava:journal-completion:v2:${encodeURIComponent(userId)}:${day}`;
    if (receipts.getItem(key) !== null) return false;
    // Synchronous read/write makes multiple save callbacks in this WebView
    // share the same claim before either can present a completion screen.
    receipts.setItem(key, 'shown');
    return receipts.getItem(key) === 'shown';
  } catch {
    return false;
  }
}
