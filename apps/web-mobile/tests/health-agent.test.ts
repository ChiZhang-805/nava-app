import assert from 'node:assert/strict';
import test from 'node:test';
import { healthAgentAdvice, type HealthAgentContext } from '../src/services/healthAgent.ts';
const date = '2026-11-22';
const base = (): HealthAgentContext => ({ date, name: '小禾', diet: 'none', sleeps: [], meals: [] });
test('single late night gets concrete wind-down, consecutive means adjacent days', () => {
  const ctx = base(); ctx.sleeps = [{ date, bedtime: '00:40' }];
  assert.equal(healthAgentAdvice('sleep', ctx, date, 'zh')?.reason, 'recent_late_sleep');
  ctx.sleeps.push({date:'2026-11-21',bedtime:'23:50'}, {date:'2026-11-20',bedtime:'01:20'});
  assert.match(healthAgentAdvice('sleep',ctx,date,'zh')!.body,/连续 3 天/);
  ctx.sleeps[1].date='2026-11-10';
  assert.equal(healthAgentAdvice('sleep',ctx,date,'en')!.reason,'recent_late_sleep');
});
test('stale, missing and midday sleep cannot invent a late-night finding', () => {
  for(const bedtime of ['12:00','22:00','bad']) {
    const ctx=base();ctx.sleeps=[{date,bedtime}];assert.equal(healthAgentAdvice('sleep',ctx,date,'zh'),null);
  }
  const ctx=base();ctx.sleeps=[{date:'2026-11-19',bedtime:'01:00'}];
  assert.equal(healthAgentAdvice('sleep',ctx,date,'zh'),null);
  assert.equal(healthAgentAdvice('sleep',ctx,'2026-11-23','zh'),null);
});
test('protein advice respects plant-based choice and does not diagnose deficiency',()=>{
  const ctx=base();ctx.diet='plant_based';ctx.meals=[{date,meal:'breakfast',foods:'粥',calories:240,protein:4}];
  const text=healthAgentAdvice('lunch',ctx,date,'zh')!.body;
  assert.match(text,/豆腐/);assert.doesNotMatch(text,/鸡蛋|缺乏|不足/);
  ctx.diet='鸡蛋过敏';assert.equal(healthAgentAdvice('lunch',ctx,date,'zh'),null);
});
test('fruit is concrete and uncertainty is explicit, fruit never substitutes for protein',()=>{
  const ctx=base();assert.equal(healthAgentAdvice('lunch',ctx,date,'zh'),null);
  ctx.meals=[{date,meal:'breakfast',foods:'米饭',calories:300,protein:null}];
  assert.match(healthAgentAdvice('lunch',ctx,date,'zh')!.body,/小苹果/);
  assert.match(healthAgentAdvice('lunch',ctx,date,'zh')!.body,/记录里还没看到/);
  ctx.meals[0].foods='苹果';assert.equal(healthAgentAdvice('lunch',ctx,date,'zh'),null);
});
test('energy comparison uses same meals and never recommends compensation',()=>{
  const ctx=base();ctx.meals=[21,20,19,18].map(day=>({date:`2026-11-${day}`,meal:'dinner',foods:'饭菜',calories:day===21?900:500,protein:30}));
  const advice=healthAgentAdvice('lunch',ctx,date,'zh')!;
  assert.equal(advice.reason,'higher_logged_meal_energy');assert.match(advice.body,/不必跳过/);
});

test('activity distinguishes missing logs, recovery, and a shorter night',()=>{
 const ctx=base();assert.equal(healthAgentAdvice('exercise',ctx,date,'zh')?.reason,'missing_activity_log');
 ctx.activities=[{date,minutes:10,steps:null,recovering:true}];assert.equal(healthAgentAdvice('exercise',ctx,date,'zh')?.reason,'activity_recovery');
 ctx.activities[0].recovering=false;ctx.sleeps=[{date,bedtime:'22:00',minutes:280}];assert.match(healthAgentAdvice('exercise',ctx,date,'zh')!.body,/慢走 5 分钟/);
 ctx.activities[0].minutes=40;assert.equal(healthAgentAdvice('exercise',ctx,date,'zh'),null);
});
test('missing logs never become missed actions, unknown water never becomes zero',()=>{
 const ctx=base();assert.equal(healthAgentAdvice('record',ctx,date,'zh'),null);ctx.loggedKinds=[];
 assert.match(healthAgentAdvice('record',ctx,date,'zh')!.body,/没记不代表没做/);
 ctx.loggedKinds=['sleep','food','sport','mood'];assert.equal(healthAgentAdvice('record',ctx,date,'zh'),null);
 ctx.hydration=[{date,ml:null}];assert.equal(healthAgentAdvice('intake',ctx,date,'zh'),null);
 ctx.hydration[0].ml=200;assert.match(healthAgentAdvice('intake',ctx,date,'zh')!.body,/没有限水要求/);
});
test('completed tasks and care by either friend suppress corresponding suggestions',()=>{
 const ctx=base();ctx.tasks=[{id:'a',title:'读论文',date,completed:true}];assert.equal(healthAgentAdvice('todo',ctx,date,'zh'),null);
 ctx.tasks[0].completed=false;assert.match(healthAgentAdvice('todo',ctx,date,'zh')!.body,/读论文/);
 ctx.now='2026-11-22T10:00:00Z';ctx.pets=[{id:'pet',name:'纳瓦咪',today:['food'],busyUntil:null}];
 assert.equal(healthAgentAdvice('pet_food',ctx,date,'zh'),null);assert.match(healthAgentAdvice('pet_exercise',ctx,date,'zh')!.body,/逗猫棒.*5 分钟/);
 ctx.pets[0].busyUntil='2026-11-22T11:00:00Z';assert.equal(healthAgentAdvice('pet_exercise',ctx,date,'zh'),null);
 ctx.pets[0].busyUntil=null;ctx.pets[0].today.push('rest');assert.equal(healthAgentAdvice('pet_rest',ctx,date,'zh'),null);
});
import { makeHealthAgentContext } from '../../../backend/supabase/functions/_shared/health-agent-context.ts';
test('journal replaces legacy meal without double counting and partial nutrients stay unknown',()=>{
 const ctx=makeHealthAgentContext(date,{username:'小禾'},[],[{record_date:date,breakfast_items:[{name:'旧记录',calories:900,protein_grams:40}],hydration_ml:null}],
 [{category:'food',recordDate:date,createdAt:'a',data:{meal:'早餐',foods:'鸡蛋',calories:80,protein:6}},{category:'food',recordDate:date,createdAt:'b',data:{meal:'早餐',foods:'粥',calories:120}}]);
 assert.equal(ctx.meals.length,1);assert.equal(ctx.meals[0].calories,200);assert.equal(ctx.meals[0].protein,null);assert.equal(ctx.hydration![0].ml,null);
});
test('specific nutrition actions distinguish sweet drinks, vegetables, and protein',()=>{
 const ctx=base();ctx.meals=[{date,meal:'lunch',foods:'牛排、可乐',calories:500,protein:25}];
 assert.match(healthAgentAdvice('dinner',ctx,date,'zh')!.body,/白水或无糖茶/);
 ctx.meals[0].foods='牛排';assert.match(healthAgentAdvice('dinner',ctx,date,'zh')!.body,/清炒青菜/);
});

test('task reminders choose the due task, not an older overdue or future item',()=>{
 const ctx=base();ctx.now='2026-11-22T06:01:00Z';
 ctx.tasks=[{id:'old',date,title:'旧事项',completed:false,at:'2026-11-22T01:00:00Z'},{id:'due',date,title:'现在事项',completed:false,at:'2026-11-22T06:00:00Z'},{id:'later',date,title:'晚些事项',completed:false,at:'2026-11-22T10:00:00Z'}];
 assert.match(healthAgentAdvice('todo',ctx,date,'zh')!.body,/现在事项/);ctx.tasks[1].completed=true;assert.equal(healthAgentAdvice('todo',ctx,date,'zh'),null);
});
