/** Project saved journal measurements into daily algorithm inputs. No invented
 * ratings, biometrics or completion; journal days take precedence over legacy
 * aggregates describing the same events. Also used by the backfill audit. */
type Row = Record<string, unknown>;
const object = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const numeric = (value: unknown): number | null => value === null || value === undefined || value === '' || !['number','string'].includes(typeof value) || !Number.isFinite(Number(value)) || Number(value) < 0 ? null : Number(value);
const total = (values: unknown[]) => { const known=values.map(numeric).filter((n):n is number=>n!==null); return known.length ? known.reduce((a,b)=>a+b,0) : null; };
export function projectJournalDaily(rows: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key=`${row.category}:${row.record_date}`;
    groups.set(key,[...(groups.get(key) ?? []),row]);
  }
  const result: Record<string, Row[]> = {mood_records:[],sleep_records:[],exercise_records:[],nutrition_records:[],focus_records:[]};
  for (const entries of groups.values()) {
    const first=entries[0], fields=entries.map(row=>object(row.fields));
    const common={record_date:first.record_date,source:'journal',estimated:entries.some(row=>row.estimated===true),note:fields.map(f=>f.notes).filter(Boolean).join('；')};
    if(first.category==='mood') result.mood_records.push({...common,feelings:fields.map(f=>f.mood).filter(Boolean),factors:fields.map(f=>f.reason).filter(Boolean),diary_content:common.note});
    if(first.category==='sleep') {
      const intervals=fields.flatMap(f=>{const start=Date.parse(String(f.startedAt??'')),end=Date.parse(String(f.endedAt??''));return Number.isFinite(start)&&Number.isFinite(end)&&end>start?[{start,end,f}]:[];}).sort((a,b)=>a.start-b.start);
      let minutes=0,end=-Infinity;
      for(const item of intervals){minutes+=Math.max(0,item.end-Math.max(end,item.start))/60000;end=Math.max(end,item.end);}
      result.sleep_records.push({...common,sleep_duration_minutes:intervals.length?Math.round(minutes):total(fields.map(f=>numeric(f.hours)===null?null:Number(f.hours)*60)),sleep_start:intervals[0]?.f.bedtime??fields.find(f=>f.bedtime)?.bedtime??null,sleep_end:intervals.reduce((last,item)=>item.end>last.end?item:last,intervals[0])?.f.wakeTime??fields.find(f=>f.wakeTime)?.wakeTime??null,self_note:common.note,device_type:'manual'});
    }
    if(first.category==='sport')result.exercise_records.push({...common,exercise_minutes:total(fields.map(f=>f.durationMinutes)),steps:total(fields.map(f=>f.steps)),calories:total(fields.map(f=>f.calories)),self_note:common.note,device_type:'manual'});
    if(first.category==='food')result.nutrition_records.push({...common,total_calories:total(fields.map(f=>f.calories)),protein_grams:total(fields.map(f=>f.protein)),carbohydrate_grams:total(fields.map(f=>f.carbs)),fat_grams:total(fields.map(f=>f.fat)),foods:fields.map(f=>f.foods).filter(Boolean),
      ...Object.fromEntries([['breakfast','早餐'],['lunch','午餐'],['dinner','晚餐'],['pantry','加餐']].map(([key,meal])=>[`${key}_items`,fields.filter(f=>f.meal===meal&&f.foods).map(f=>({name:f.foods,protein_grams:numeric(f.protein),carbohydrate_grams:numeric(f.carbs),fat_grams:numeric(f.fat)}))]))});
    if(first.category==='focus') {
      const focus=entries.map(row=>object(row.focus));
      const elapsed=total(focus.map(f=>f.elapsedMs));
      result.focus_records.push({...common,total_minutes:elapsed===null?null:elapsed/60000,completed_sessions:focus.filter(f=>f.taskCompleted===true).length,recorded_sessions:entries.length});
    }
  }
  return result;
}
export function journalFirstRows(legacy: Row[], journal: Row[]) {
  const dates=new Set(journal.map(row=>row.record_date));
  return [...legacy.filter(row=>!dates.has(row.record_date)),...journal].sort((a,b)=>String(a.record_date).localeCompare(String(b.record_date)));
}
