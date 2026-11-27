import { agentClock, agentNumber, type AgentMeal, type AgentSleep, type HealthAgentContext } from './health-agent.ts';
type Row = Record<string, unknown>;
type Journal = { category: string; recordDate: string; data: Row; createdAt: string };
export function makeHealthAgentContext(date: string, profile: Row, sleepRows: Row[], dietRows: Row[], journal: Journal[], activityRows: Row[] = [], taskRows: Row[] = []): HealthAgentContext {
  const answers = (profile.onboarding_answers ?? {}) as Row;
  const sleeps = new Map<string, AgentSleep>();
  for (const row of sleepRows) {
    const bedtime = agentClock(row.sleep_start); if (bedtime) sleeps.set(String(row.record_date), { date: String(row.record_date), bedtime, minutes: agentNumber(row.sleep_duration_minutes) });
  }
  const meals = new Map<string, AgentMeal>();
  for (const row of dietRows) for (const meal of ['breakfast', 'lunch', 'dinner'] as const) {
    const items = row[`${meal}_items`]; if (!Array.isArray(items) || !items.length) continue;
    const sum = (field: string) => { const values = items.map(i => agentNumber(i?.[field])); return values.every(n => n !== null) ? values.reduce<number>((a, n) => a + n!, 0) : null; };
    const day = String(row.record_date);
    meals.set(`${day}:${meal}`, { date: day, meal, time: agentClock(row[`${meal}_time`]) ?? undefined, foods: items.map(i => String(i?.name ?? '')).join('、'), calories: sum('calories'), protein: sum('protein_grams') });
  }
  const grouped = new Map<string, AgentMeal[]>();
  for (const r of [...journal].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (r.category === 'sleep') {
      const bedtime = agentClock(r.data.bedtime);
      // Daytime naps must not replace the main night's bedtime.
      if (bedtime && (bedtime >= '18:00' || bedtime < '06:00')) sleeps.set(r.recordDate, { date: r.recordDate, bedtime, minutes: agentNumber(r.data.hours) === null ? null : Number(r.data.hours)*60 });
    }
    if (r.category !== 'food') continue;
    const meal = ({ 早餐: 'breakfast', 午餐: 'lunch', 晚餐: 'dinner' } as const)[String(r.data.meal) as '早餐' | '午餐' | '晚餐'];
    if (!meal) continue;
    const key = `${r.recordDate}:${meal}`, rows = grouped.get(key) ?? [];
    rows.push({ date: r.recordDate, meal, time: agentClock(r.data.time) ?? undefined, foods: String(r.data.foods ?? ''), calories: agentNumber(r.data.calories), protein: agentNumber(r.data.protein) }); grouped.set(key, rows);
  }
  // Journal wins for a meal/day; several dishes aggregate into one meal.
  for (const [key, rows] of grouped) meals.set(key, { ...rows[0], foods: rows.map(r => r.foods).join('、'),
    calories: rows.every(r => r.calories !== null) ? rows.reduce((s, r) => s + r.calories!, 0) : null,
    protein: rows.every(r => r.protein !== null) ? rows.reduce((s, r) => s + r.protein!, 0) : null });
  const activities = new Map(activityRows.map(r=>[String(r.record_date), {date:String(r.record_date), minutes:agentNumber(r.exercise_minutes), steps:agentNumber(r.steps), recovering:r.has_injury===true || r.recovery_status==='not_recovered', time:undefined as string | undefined}]));
  const sports = journal.filter(r=>r.category==='sport');
  for (const day of new Set(sports.map(r=>r.recordDate))) {
    const records = sports.filter(r=>r.recordDate===day), previous = activities.get(day);
    const minutes = records.map(r=>agentNumber(r.data.durationMinutes));
    activities.set(day,{date:day,minutes:minutes.every(n=>n!==null)?minutes.reduce<number>((s,n)=>s+n!,0):null,steps:previous?.steps??null,
      recovering:previous?.recovering===true || records.some(r=>/未恢复|不适|疼|not.recovered|pain/i.test(String(r.data.recovery??''))),time:agentClock(records[0].data.startTime)??undefined});
  }
  const logged = new Set(journal.filter(r=>r.recordDate===date).map(r=>r.category));
  if(sleeps.has(date))logged.add('sleep'); if([...meals.values()].some(m=>m.date===date))logged.add('food'); if(activities.has(date))logged.add('sport');
  return { date, now: new Date().toISOString(), name: String(profile.username ?? ''), diet: [profile.diet_preference, ...(Array.isArray(answers.dietPreferences) ? answers.dietPreferences : [])].filter(Boolean).join(','), sleeps: [...sleeps.values()], meals: [...meals.values()],
    activities:[...activities.values()], hydration:dietRows.map(r=>({date:String(r.record_date),ml:agentNumber(r.hydration_ml)})), loggedKinds:[...logged],
    tasks:taskRows.map(r=>({id:String(r.id),title:String(r.title??''),date:String(r.scheduled_date),at:typeof r.reminder_at==='string'?r.reminder_at:undefined,completed:r.completed===true,minutes:agentNumber(r.estimated_minutes)})) };
}
