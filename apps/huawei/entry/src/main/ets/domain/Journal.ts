import { CATEGORIES, CategoryDefinition, ClientError, JournalCategory, JournalDraft, JournalFields, JournalRow } from './Models';

export function localDate(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export function categoryDefinition(category: JournalCategory): CategoryDefinition {
  const result = CATEGORIES.find((item: CategoryDefinition) => item.id === category);
  if (!result) throw new ClientError('validation', 0, '请选择记录类别');
  return result;
}
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00`);
  return Number.isFinite(parsed.getTime()) && localDate(parsed) === value;
}
export function makeDraft(id: string, category: JournalCategory, date: string, primary: string, secondary: string, notes: string): JournalDraft {
  const definition = categoryDefinition(category);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new ClientError('validation', 0, '记录编号无效');
  if (!validDate(date) || date > localDate()) throw new ClientError('validation', 0, '请选择今天或之前的有效日期');
  const value = primary.trim();
  if (!value || Array.from(value).length > definition.maxLength) throw new ClientError('validation', 0, `请填写${definition.prompt}，不超过${definition.maxLength}字`);
  const noteLimit = category === 'focus' || category === 'sport' ? 60 : 32;
  if (Array.from(notes.trim()).length > noteLimit) throw new ClientError('validation', 0, `备注最多${noteLimit}字`);
  const fields: JournalFields = {};
  fields[definition.primaryKey] = value;
  if (notes.trim()) fields['notes'] = notes.trim();
  if (category === 'focus' || category === 'sport') {
    const minutes = Number(secondary);
    const maximum = category === 'focus' ? 720 : 1440;
    if (!secondary.trim() || !Number.isFinite(minutes) || minutes <= 0 || minutes > maximum) throw new ClientError('validation', 0, `时长须大于0且不超过${maximum}分钟`);
    fields['durationMinutes'] = minutes;
  }
  if (category === 'sleep') {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(secondary.trim())) throw new ClientError('validation', 0, '请填写有效的入睡和起床时间');
    fields['wakeTime'] = secondary.trim();
    // Date is the wake-up day, matching the existing journal. No invented duration or quality.
    fields['wakeDate'] = date;
    const bedtime = new Date(`${date}T12:00:00`);
    if (value >= secondary.trim()) bedtime.setDate(bedtime.getDate() - 1);
    fields['bedDate'] = localDate(bedtime);
    const start = new Date(`${String(fields['bedDate'])}T${value}:00`);
    const end = new Date(`${date}T${secondary.trim()}:00`);
    const hours = (end.getTime() - start.getTime()) / 3600000;
    if (!Number.isFinite(hours) || hours <= 0 || hours > 24) throw new ClientError('validation', 0, '睡眠时间段须大于0且不超过24小时');
    fields['startedAt'] = start.toISOString(); fields['endedAt'] = end.toISOString(); fields['hours'] = hours;
  }
  if (category === 'food' && secondary.trim()) {
    if (!['早餐', '午餐', '晚餐', '加餐'].includes(secondary.trim())) throw new ClientError('validation', 0, '餐次可填写早餐 午餐 晚餐或加餐');
    fields['meal'] = secondary.trim();
  }
  const draft: JournalDraft = { id: id, category: category, recordDate: date, data: fields, source: 'manual', estimated: false };
  if (category === 'focus') {
    // Same self-reported completion protocol as journal/js/app.js. These are not timer timestamps.
    draft.focus = { elapsedMs: Number(fields['durationMinutes']) * 60000, restMs: 0, plannedMs: null, taskCompleted: false, reachedTarget: false, provenance: 'self-reported' };
  }
  return draft;
}
export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes}分钟`;
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return rest === 0 ? `${hours}小时` : `${hours}小时${rest}分钟`;
}
export function recordSummary(row: JournalRow): string {
  const primary = row.fields[categoryDefinition(row.category).primaryKey];
  const value = typeof primary === 'string' ? primary : '';
  if (row.category === 'sleep') return `${value} – ${String(row.fields['wakeTime'] || '')}`;
  const duration = row.fields['durationMinutes'];
  return typeof duration === 'number' ? `${value} · ${durationLabel(duration)}` : value;
}
export function recordTime(row: JournalRow): string {
  const explicit = row.fields['mealTime'] || row.fields['startTime'] || row.fields['bedtime'];
  if (typeof explicit === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(explicit)) return explicit;
  const date = new Date(row.created_at);
  return Number.isFinite(date.getTime()) ? `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` : '';
}
