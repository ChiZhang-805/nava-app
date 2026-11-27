import test from 'node:test';
import assert from 'node:assert/strict';
import {projectJournalDaily,journalFirstRows} from '../../backend/supabase/functions/_shared/journal-daily-inputs.ts';
const day='2026-11-10';
test('journal measurements replace duplicate daily totals without turning missing nutrients into zero',()=>{
 const p=projectJournalDaily([{record_date:day,category:'food',fields:{calories:400,protein:20}},{record_date:day,category:'food',fields:{calories:600}}]);
 const merged=journalFirstRows([{record_date:day,total_calories:1000},{record_date:'2026-11-09',total_calories:300}],p.nutrition_records);
 assert.equal(merged.length,2);assert.equal(merged[1].total_calories,1000);assert.equal(merged[1].protein_grams,20);assert.equal(merged[1].fat_grams,null);
});
test('overlapping sleep entries count elapsed time once, across midnight',()=>{
 const p=projectJournalDaily([{record_date:day,category:'sleep',fields:{startedAt:'2026-11-09T23:00:00+08:00',endedAt:'2026-11-10T07:00:00+08:00',bedtime:'23:00',wakeTime:'07:00'}},{record_date:day,category:'sleep',fields:{startedAt:'2026-11-10T02:00:00+08:00',endedAt:'2026-11-10T06:00:00+08:00'}}]);
 assert.equal(p.sleep_records[0].sleep_duration_minutes,480);
 assert.equal(p.sleep_records[0].sleep_end,'07:00');
});
test('emotion intensity is not valence; planned focus is not completed focus',()=>{
 const p=projectJournalDaily([{record_date:day,category:'mood',fields:{mood:'焦虑',intensity:9}},{record_date:day,category:'focus',fields:{durationMinutes:60},focus:{plannedMs:3600000,elapsedMs:600000,taskCompleted:false}}]);
 assert.equal(p.mood_records[0].mood_score,undefined);assert.equal(p.focus_records[0].total_minutes,10);assert.equal(p.focus_records[0].completed_sessions,0);
});
