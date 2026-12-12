import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  claimJournalDailyCompletion as claim,
  journalCompletionSceneForDay,
  journalCompletionSceneIds,
} from '../src/services/journalDailyCompletion.ts';

const now = new Date(2026, 10, 20, 12);
const categories = ['mood', 'food', 'sport', 'focus', 'sleep', 'face'] as const;
const saved = (category = 'mood', id = 'new', date = now, version = 1) => ({
  id, category, createdAt: date.toISOString(), recordDate: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`, version,
});
function store() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}

test('only the sixth distinct acknowledged journal category can claim completion', () => {
  for (const finalCategory of categories) {
    const previous = categories.filter(category => category !== finalCategory).map((category, index) => saved(category, `previous-${index}`));
    assert.equal(claim('user', saved(finalCategory), previous, now, store()), true, finalCategory);
    assert.equal(claim('user', saved(finalCategory), previous.slice(0, 4), now, store()), false, `${finalCategory} before all six`);
    assert.equal(claim('user', saved(finalCategory), [...previous, saved(finalCategory, 'already-present')], now, store()), false, `${finalCategory} duplicate`);
  }
});

test('one receipt per account/device day survives navigation and service restart', () => {
  const storage = store();
  const previous = categories.slice(0, 5).map((category, index) => saved(category, `previous-${index}`));
  assert.equal(claim('user', saved('face'), previous, now, storage), true);
  assert.equal(claim('user', saved('face', 'retry'), previous, now, storage), false);
  const restartedStorage = { getItem: storage.getItem, setItem: storage.setItem };
  assert.equal(claim('user', saved('face', 'restart'), previous, now, restartedStorage), false);
  const tomorrow = new Date(2026, 10, 21, 0, 1);
  const tomorrowPrevious = categories.slice(0, 5).map((category, index) => saved(category, `tomorrow-${index}`, tomorrow));
  assert.equal(claim('user', saved('face', 'tomorrow-final', tomorrow), tomorrowPrevious, tomorrow, restartedStorage), true);
  assert.equal(claim('other-user', saved('face', 'other-final'), previous, now, storage), true);
});

test('backdated records, edits, non-journal categories and unpersisted claims do not present', () => {
  const storage = store();
  const previous = categories.slice(0, 5).map((category, index) => saved(category, `previous-${index}`));
  const yesterday = new Date(2026, 10, 19, 23, 59);
  assert.equal(claim('user', saved('face', 'backdated', yesterday), previous, now, storage), false);
  for (const category of ['checkin', 'ai', 'task', 'share', 'goal', 'nutrition', 'exercise', '']) assert.equal(claim('user', saved(category), previous, now, storage), false);
  for (const version of [0, 2, 3]) assert.equal(claim('user', saved('face', 'edit', now, version), previous, now, storage), false);
  assert.equal(claim('user', { ...saved('face'), version: undefined }, previous, now, storage), false);
  assert.equal(claim('user', { ...saved('face'), createdAt: 'invalid', recordDate: undefined }, previous, now, storage), false);
  assert.equal(claim('', saved('face'), previous, now, storage), false);
  assert.equal(claim('user', saved('face'), previous, now, { getItem: () => null, setItem: () => { throw Error('Storage blocked'); } }), false);
  assert.equal(claim('user', saved('face'), previous, now, { getItem: () => null, setItem: () => {} }), false);
});

test('the daily scene is stable, account-scoped and uses all eight installed backgrounds', () => {
  const first = journalCompletionSceneForDay('user', now);
  assert.equal(journalCompletionSceneForDay('user', new Date(2026, 10, 20, 23, 59)), first);
  assert.ok(journalCompletionSceneIds.includes(first));
  const sampled = new Set<string>();
  for (let day = 1; day <= 80; day += 1) sampled.add(journalCompletionSceneForDay('user', new Date(2026, 10, day, 12)));
  assert.deepEqual([...sampled].sort(), [...journalCompletionSceneIds]);
});

test('parent claims after persistence, passes a transient scene, and Continue exits home', () => {
  const bridge = readFileSync('apps/web-mobile/src/features/journal/JournalExperience.tsx', 'utf8');
  assert.match(bridge, /const saved=await saveJournal[\s\S]*?showDailyCompletion[\s\S]*?dailyCompletionScene/);
  const app = readFileSync('apps/web-mobile/public/journal/js/app.js', 'utf8');
  assert.equal((app.match(/finishSavedRecord\(state.record\)/g) ?? []).length, 3);
  assert.equal((app.match(/navigate\("celebrate"\)/g) ?? []).length, 1);
  assert.match(app, /const celebrate = record.showDailyCompletion === true;\s*delete record.showDailyCompletion;\s*if \(!celebrate\) \{ openReview/);
  assert.match(app, /animation.scene === "celebrate"\) \{\s*navigate\("home"\)/);
  assert.doesNotMatch(readFileSync('apps/web-mobile/src/App.tsx', 'utf8'), /rewardQueue|setRewardQueue/);
});
