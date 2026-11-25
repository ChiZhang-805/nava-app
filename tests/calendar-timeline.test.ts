import assert from 'node:assert/strict';
import test from 'node:test';
import { activityTime, calendarActivities, calendarWeek, publicRecordDetail } from '../src/services/calendarTimeline.ts';
import type { TrendBundle } from '../src/types.ts';
const empty:TrendBundle={moods:[],sleeps:[],exercises:[],nutritions:[],faces:[],focus:[],focusDistributions:[],healthMetrics:[],rhythms:[]};
test('week is Monday to Sunday across year and leap-month boundaries',()=>{
 assert.deepEqual(calendarWeek('2026-01-01'),['2025-12-29','2025-12-30','2025-12-31','2026-01-01','2026-01-02','2026-01-03','2026-01-04']);
 assert.equal(calendarWeek('2024-03-01')[3],'2024-02-29');
});
test('timeline uses explicit event times and falls back to the save completion time',()=>{
 const journal=[
  {id:'late',category:'sport' as const,recordDate:'2026-11-22',data:{activity:'散步',startTime:'15:00',endTime:'15:35',durationMinutes:35},createdAt:'2026-11-22T08:00:00Z'},
  {id:'early',category:'food' as const,recordDate:'2026-11-22',data:{meal:'早餐',mealTime:'08:00',foods:['鸡蛋']},createdAt:'2026-11-22T12:00:00Z'},
  {id:'unknown',category:'mood' as const,recordDate:'2026-11-22',data:{mood:'平静'},createdAt:'2026-11-22T01:00:00Z'},
  {id:'other',category:'food' as const,recordDate:'2026-11-21',data:{mealTime:'07:00'},createdAt:'2026-11-22T01:00:00Z'},
 ];
 const rows=calendarActivities({...empty,journal},'2026-11-22','zh');
 assert.deepEqual(rows.map(r=>r.id),['journal-early','journal-unknown','journal-late']);
 assert.match(rows[1].start,/^\d{2}:\d{2}$/);assert.equal(rows[0].end,null);
 assert.equal(rows[2].end,'15:35');assert.equal(rows[2].minutes,35);
 assert.equal(rows[0].detail,'鸡蛋');
 assert.equal(activityTime('25:30'),null);assert.equal(activityTime('invalid'),null);
 assert.deepEqual(calendarActivities(empty,'2026-11-22','zh'),[]);
});
test('legacy overnight sleep retains endpoints and missing duration stays missing',()=>{
 const rows=calendarActivities({...empty,sleeps:[{id:'sleep',record_date:'2026-11-22',sleep_start:'23:00',sleep_end:'07:00',sleep_duration_minutes:null} as TrendBundle['sleeps'][number]]},'2026-11-22','zh');
 assert.equal(rows[0].start,'23:00');assert.equal(rows[0].end,'07:00');assert.equal(rows[0].minutes,null);
});
test('duplicate events collapse and internal fixture copy never reaches the public timeline',()=>{
 const bundle:TrendBundle={...empty,
  sleeps:[{id:'sleep',record_date:'2026-11-22',sleep_start:'00:03',sleep_end:'07:08',sleep_duration_minutes:425,self_note:'[模拟测试] 供内部长期记录与界面联调使用；不是设备测量或医疗判断。睡了7小时5分'} as TrendBundle['sleeps'][number]],
  journal:[{id:'journal-sleep',category:'sleep',recordDate:'2026-11-22',data:{bedtime:'00:03',wakeTime:'07:08',durationMinutes:425,notes:'模拟记录：睡了7小时5分'},createdAt:'2026-11-22T07:08:00Z'}],
 };
 const rows=calendarActivities(bundle,'2026-11-22','zh');
 assert.equal(rows.length,1);
 assert.equal(rows[0].minutes,425);
 assert.doesNotMatch(rows[0].detail,/模拟|内部|医疗判断/);
 assert.equal(publicRecordDetail('[模拟测试] 供内部长期记录与界面联调使用；不是设备测量或医疗判断。继续保持自己的节奏'),'继续保持自己的节奏');
});
