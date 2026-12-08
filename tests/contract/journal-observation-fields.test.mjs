import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function fixture() {
  const calls = [];
  const context = vm.createContext({__fluffyModules:{'entry-i18n.js':{t:(zh)=>zh}}, structuredClone,
    window:{NavaJournal:{initial:{records:[],settings:{}},call:async(method,payload)=>{
      calls.push({method,payload}); return {...payload.record,version:2,availableAt:'2026-12-08T12:00:00Z'};
    }}}});
  for (const name of ['model','sleep-time','catalog','record-observation','journal-store','entry-action']) vm.runInContext(readFileSync(`apps/web-mobile/public/journal/js/${name}.js`,'utf8'),context);
  return {context,calls,catalog:context.__fluffyModules['catalog.js'],observation:context.__fluffyModules['record-observation.js'],store:context.__fluffyModules['journal-store.js']};
}
const plain=value=>JSON.parse(JSON.stringify(value));

test('supplemental optional groups do not become completion requirements',()=>{
  const {context}=fixture();
  const state=context.__fluffyModules['entry-action.js'].inspect('sleep',{bedtime:'23:00',wakeTime:'07:00',quality:'睡得不错',notes:'休息好了'},{recordDate:'2026-12-07'});
  assert.equal(state.complete,true);assert.equal(state.canSubmit,true);assert.deepEqual(plain(state.missing),[]);
});

test('new optional fields retain explicit zero, omit no existing fields and reject invalid bounds',()=>{
  const {catalog}=fixture();
  for(const [category,core,extra] of [
    ['mood',{mood:'平静',intensity:5},{moodScore:0,stressScore:0,fatigueScore:0,socialMinutes:0,firstContactTime:'08:30'}],
    ['food',{foods:'咖啡',calories:0},{fiber:0,waterMl:250,caffeineMg:0}],
    ['sport',{activity:'散步',durationMinutes:30,steps:0},{sedentaryMinutes:0,restingHrBpm:60,hrvSdnnMs:42.7,wearHours:0}],
    ['focus',{task:'阅读',durationMinutes:25},{dayActivityStartTime:'09:00',screenMinutes:0}]
  ]) {
    const result=catalog.validate(category,{...core,...extra},true,{recordDate:'2026-12-07'});
    assert.equal(result.ok,true,JSON.stringify(result.errors));
    for(const [key,value]of Object.entries(extra))assert.equal(result.value[key],value,key);
    const missing=catalog.validate(category,core,true,{recordDate:'2026-12-07'});
    for(const key of Object.keys(extra).filter(key=>typeof extra[key]==='number'))assert.equal(missing.value[key],null,key);
  }
  assert.equal(catalog.validate('mood',{mood:'平静',stressScore:101}).ok,false);
  assert.equal(catalog.validate('sport',{activity:'走路',durationMinutes:30,restingHrBpm:60.5}).ok,false);
  assert.equal(catalog.validate('food',{foods:'水',waterMl:-1}).ok,false);
});

test('all four sleep events retain dates across midnight without equating waking and getting up',()=>{
  const {catalog}=fixture();
  const data={bedtime:'00:15',wakeTime:'07:00',inBedTime:'23:45',outOfBedTime:'07:20',sleepLatencyMinutes:30,wasoMinutes:0,napMinutes:0};
  const result=catalog.validate('sleep',data,true,{recordDate:'2026-12-07',timeZone:'Asia/Shanghai'});
  assert.equal(result.ok,true,JSON.stringify(result.errors));
  assert.equal(result.value.inBedDate,'2026-12-06');
  assert.equal(result.value.bedDate,'2026-12-07');
  assert.equal(result.value.wakeDate,'2026-12-07');
  assert.equal(result.value.outOfBedDate,'2026-12-07');
  assert.equal(result.value.startedAt,'2026-12-06T16:15:00.000Z');
  assert.equal(result.value.endedAt,'2026-12-06T23:00:00.000Z');
  const invalid=catalog.validate('sleep',{...data,inBedDate:'2026-12-07'},true,{recordDate:'2026-12-07',timeZone:'Asia/Shanghai'});
  assert.equal(invalid.ok,false);
  assert.equal(catalog.validate('sleep',{...data,wasoMinutes:500},true,{recordDate:'2026-12-07'}).ok,false);
});

test('daily totals including explicit zero cannot become morning-only coverage',()=>{
  const {observation}=fixture();
  const original={observedAt:'2026-12-07T00:00:00Z',periodStartAt:null,periodEndAt:'2026-12-07T00:00:00Z',timeZone:'Asia/Shanghai',timeStepMin:5,coverage:'event',provenance:'manual'};
  const result=observation.prepare({category:'mood',data:{mood:'平静',socialMinutes:0},recordDate:'2026-12-07',observation:original,existing:true});
  assert.equal(result.coverage,'day');
  assert.equal(result.periodEndAt,'2026-12-07T16:00:00.000Z');
  assert.equal(result.periodStartAt,'2026-12-06T16:00:00.000Z');
  assert.equal(result.observedAt,original.observedAt);
  assert.equal(original.coverage,'event');
});

test('ordinary current events and known sleep intervals get usable bounds without forged backfill times',()=>{
  const {observation}=fixture(),now=new Date('2026-12-08T12:00:00.000Z');
  const mood=observation.prepare({category:'mood',data:{mood:'Calm'},recordDate:'2026-12-08'},now);
  assert.equal(mood.observedAt,now.toISOString());assert.equal(mood.periodStartAt,mood.observedAt);assert.equal(mood.periodEndAt,mood.observedAt);
  const data={startedAt:'2026-12-07T16:15:00.000Z',endedAt:'2026-12-07T23:00:00.000Z'};
  const sleep=observation.prepare({category:'sleep',data,recordDate:'2026-12-08'},now);
  assert.equal(sleep.observedAt,data.endedAt);assert.equal(sleep.periodStartAt,data.startedAt);assert.equal(sleep.periodEndAt,data.endedAt);
  const older=observation.prepare({category:'sleep',data:{startedAt:'2026-12-01T16:15:00Z',endedAt:'2026-12-01T23:00:00Z'},recordDate:'2026-12-02'},now);
  assert.equal(older.observedAt,'2026-12-01T23:00:00Z');assert.equal(older.periodEndAt,older.observedAt);
  const explicit={...sleep,observedAt:'2026-12-08T02:00:00Z',timeZone:'Asia/Shanghai'};
  const extended=observation.prepare({category:'sleep',data:{...data,inBedDate:'2026-12-07',inBedTime:'23:45',outOfBedDate:'2026-12-08',outOfBedTime:'07:20'},recordDate:'2026-12-08',observation:explicit},now);
  assert.equal(extended.periodStartAt,'2026-12-07T15:45:00.000Z');assert.equal(extended.periodEndAt,explicit.observedAt);
  const legacy=observation.prepare({category:'mood',data:{mood:'Calm'},recordDate:'2026-12-02',existing:true},now);
  assert.equal(legacy.observedAt,null);assert.equal(legacy.periodStartAt,null);assert.equal(legacy.periodEndAt,null);
});

test('unknown backfill event time remains unknown and device precision is not rounded',()=>{
  const {observation}=fixture();
  const past=observation.prepare({category:'mood',data:{mood:'平静'},recordDate:'2026-12-01'},new Date('2026-12-08T12:00:00Z'));
  assert.equal(past.observedAt,null);
  const actual={observedAt:'2026-12-01T09:37:22.475Z',periodStartAt:null,periodEndAt:null,timeZone:'Europe/London',timeStepMin:5,coverage:'event',provenance:'device'};
  const result=observation.prepare({category:'sport',data:{activity:'散步',durationMinutes:10,hrvSdnnMs:42.7},recordDate:'2026-12-01',observation:actual,existing:true});
  assert.equal(result.observedAt,actual.observedAt);assert.equal(result.timeStepMin,null);
  const interval={...actual,observedAt:'2026-12-01T07:00:41.250Z',coverage:'interval',periodStartAt:'2026-12-01T00:15:22.475Z',periodEndAt:'2026-12-01T07:00:41.250Z'};
  const sleep=observation.prepare({category:'sleep',data:{startedAt:'2026-12-01T00:15:00Z',endedAt:'2026-12-01T07:00:00Z'},recordDate:'2026-12-01',observation:interval,existing:true});
  assert.equal(sleep.periodStartAt,interval.periodStartAt);assert.equal(sleep.periodEndAt,interval.periodEndAt);
});

test('explicit time parser rejects nonexistent dates and DST gaps',()=>{
  const {observation}=fixture();
  assert.throws(()=>observation.parseInput('2026-02-30T12:00','Asia/Shanghai'));
  assert.throws(()=>observation.parseInput('2026-03-29T01:30','Europe/London'));
  assert.equal(observation.parseInput('2026-12-07T08:10','Asia/Shanghai'),'2026-12-07T00:10:00.000Z');
});

test('timer completion records exact actual interval and completion, retaining daily coverage',()=>{
  const {observation}=fixture();
  const original={observedAt:'2026-12-07T14:55:00Z',periodStartAt:null,periodEndAt:null,timeZone:'Asia/Shanghai',timeStepMin:5,coverage:'event',provenance:'manual'};
  const focus={startedAt:'2026-12-07T15:30:22.475Z',endedAt:'2026-12-07T16:15:41.250Z'};
  const actual=observation.completeFocus({data:{task:'Read'},recordDate:'2026-12-07',observation:original,focus});
  assert.equal(actual.observedAt,focus.endedAt);assert.equal(actual.periodStartAt,focus.startedAt);assert.equal(actual.periodEndAt,focus.endedAt);assert.equal(actual.timeStepMin,null);assert.equal(actual.coverage,'interval');
  const daily=observation.completeFocus({data:{task:'Read',screenMinutes:0},recordDate:'2026-12-07',observation:original,focus});
  assert.equal(daily.coverage,'day');assert.equal(daily.periodStartAt,'2026-12-06T16:00:00.000Z');assert.equal(daily.periodEndAt,focus.endedAt);assert.equal(daily.observedAt,focus.endedAt);
  const legacy=observation.completeFocus({data:{task:'Read'},recordDate:'2026-12-07',observation:original,focus:{endedAt:focus.endedAt}});
  assert.equal(legacy.periodStartAt,null);assert.equal(legacy.coverage,'event');
});

test('store save/edit/readback keeps new fields and server returned receipt',async()=>{
  const {catalog,store,context,calls}=fixture();
  const record={id:'00000000-0000-4000-8000-000000000001',category:'mood',recordDate:'2026-12-01',createdAt:'2026-12-01T10:00:00Z',version:1,updatedAt:'2026-12-01T10:00:00Z',data:{mood:'平静',stressScore:0,socialMinutes:15},observation:{observedAt:'2026-12-01T08:00:00Z',timeZone:'Asia/Shanghai',coverage:'day',provenance:'manual',timeStepMin:5,periodEndAt:'2026-12-01T16:00:00Z',periodStartAt:'2026-11-30T16:00:00Z'}};
  context.window.NavaJournal.initial.records=[structuredClone(record)];
  const edit={...record,data:{...record.data,socialMinutes:0},expectedUpdatedAt:record.updatedAt};
  assert.equal(await store.save(edit),true);
  assert.deepEqual(plain(calls[0].payload.record.observation),record.observation);
  assert.equal(calls[0].payload.expectedVersion,1);
  assert.equal(store.records()[0].data.socialMinutes,0);
  assert.equal(store.records()[0].availableAt,'2026-12-08T12:00:00Z');
  assert.ok(catalog.rows(store.records()[0]).some(row=>row.label==='Daily social time'&&row.value==='0 min'));
});
