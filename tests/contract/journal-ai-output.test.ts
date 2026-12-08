import assert from "node:assert/strict";
import test from "node:test";
import { journalOutput, extractionFields, supportsMeasurement } from "../../backend/supabase/functions/journal-assistant/output.ts";
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test("record runs reject wrong shapes and invalid numeric values before persistence", () => {
  for (const value of [[], null, { wrong: true }, { fields: [] }, { fields: { calories: "many" } }, { fields: { calories: 16000 } }]) {
    assert.throws(() => journalOutput(value, "food", "extract", false), /字段无效/);
  }
  assert.deepEqual(journalOutput({ fields: { calories: null, foods: "米饭", diagnosis: "not allowed" } }, "food", "extract", false), { fields: { foods: "米饭" }, warnings: [], estimated: false });
});

test("valid optional catalog fields survive a round trip across all six categories", () => {
  const cases = {
    mood: { mood: "开心", reason: "完成任务", notes: "记录", intensity: 8, reasonTags: ["学习"] },
    food: { meal: "午餐", foods: "米饭", portion: "一碗", mealTime: "12:00", selfAssessment: "一般", notes: "记录", calories: 200, protein: 5, carbs: 40, fat: 2 },
    sport: { activity: "跑步", durationMinutes: 30, notes: "记录", intensity: "适中", recovery: "有点累", startTime: "20:00", endTime: "20:30", steps: 8000 },
    sleep: { bedtime: "23:00", wakeTime: "07:00", quality: "精神好", notes: "记录" },
    face: { feeling: "精神好", eyeArea: "自然", skinAppearance: "有泛红", captureMode: "素颜", notes: "记录" },
    focus: { task: "阅读", durationMinutes: 25, notes: "一章" },
  };
  for (const category of Object.keys(cases) as Array<keyof typeof cases>) assert.deepEqual(journalOutput({ fields: cases[category] }, category, "extract", false).fields, cases[category]);
  assert.throws(() => journalOutput({ fields: { durationMinutes: 0 } }, "focus", "extract", false));
  assert.throws(() => journalOutput({ fields: { durationMinutes: 0 } }, "sport", "extract", false));
});

test("image drafts cannot persist inferred subjective fields or meal time", () => {
  assert.deepEqual(journalOutput({ fields: { eyeArea: "光线偏暗", feeling: "不开心", notes: "invented" } }, "face", undefined, true), { fields: { eyeArea: "光线偏暗" }, warnings: [], estimated: false });
  const food = journalOutput({ fields: { foods: "米饭", meal: "早餐", mealTime: "08:00", calories: 250 } }, "food", undefined, true);
  assert.deepEqual(food.fields, { foods: "米饭", calories: 250 });
});

test("text-only mood observations retain explicit uncertainty and require confirmation", () => {
  const result = journalOutput({ fields: { mood: "可能失落" }, emotion: { basis: "inferred", evidence: "白忙一天", acousticEvidence: "fictional audio", needsConfirmation: false } }, "mood", "extract", false);
  assert.deepEqual(result.emotion, { basis: "inferred", evidence: "白忙一天", acousticEvidence: "", needsConfirmation: true });
});

function clientModules() {
  const context=vm.createContext({__fluffyModules:{'entry-i18n.js':{language:()=> 'zh'}}});
  for(const name of ['model','sleep-time','catalog','journal-guidance','ai-journal']) vm.runInContext(readFileSync(`apps/web-mobile/public/journal/js/${name}.js`,'utf8'),context);
  return context.__fluffyModules;
}

test('all editor fields have guides and server extraction definitions, with optional extras excluded from missing questions',()=>{
  const modules=clientModules();
  for(const [category,keys] of Object.entries(extractionFields)) {
    const definitions=modules['journal-guidance.js'].fields(category);
    assert.deepEqual(Array.from(definitions,(field:{key:string})=>field.key).sort(), [...keys].sort());
    for(const field of definitions) assert.ok(field.meaning&&field.source&&field.exclude,`${category}.${field.key}`);
    const context=modules['journal-guidance.js'].context(category,{current:{stressScore:0}});
    assert.ok(!context.missing.some((key:string)=>definitions.find((f:{key:string})=>f.key===key).optionalSupplement));
  }
  assert.equal(modules['journal-guidance.js'].context('mood',{current:{stressScore:0}}).current.stressScore,'0');
});

test('all 23 supplementary values survive provider, server and client validation with explicit current evidence',()=>{
  const modules=clientModules();
  const cases={
    mood:{moodScore:0,stressScore:0,fatigueScore:42,firstContactTime:'08:10',socialMinutes:0},
    food:{fiber:3.7,waterMl:250,caffeineMg:0},
    focus:{dayActivityStartTime:'09:00',screenMinutes:0},
    sport:{sedentaryMinutes:0,restingHrBpm:60,hrvSdnnMs:42.7,wearHours:12.5},
    sleep:{inBedTime:'23:45',inBedDate:'2026-12-07',bedDate:'2026-12-08',wakeDate:'2026-12-08',outOfBedTime:'07:20',outOfBedDate:'2026-12-08',sleepLatencyMinutes:30,wasoMinutes:0,napMinutes:0},
  };
  for(const category of Object.keys(cases) as Array<keyof typeof cases>){
    const data=category==='sleep'?{...cases[category],bedtime:'00:15',wakeTime:'07:00'}:cases[category];
    const text=JSON.stringify(data);
    const server=journalOutput({fields:data},category,'extract',false,{text});
    assert.deepEqual(server.fields,data,category);
    const client=modules['ai-journal.js'].sanitize(server,category,{text,recordDate:'2026-12-08'});
    for(const [key,value] of Object.entries(data))assert.equal(client.fields[key],value,`${category}.${key}`);
  }
});

test('unmentioned, visual, current-context and unrelated measurements cannot enter new fields',()=>{
  for(const vision of [false,true]){
    assert.deepEqual(journalOutput({fields:{moodScore:80,stressScore:90,fatigueScore:70,firstContactTime:'08:00'}},'mood','extract',vision,{text:'我觉得很累'}).fields,{});
    assert.deepEqual(journalOutput({fields:{restingHrBpm:62,hrvSdnnMs:42.7,wearHours:12}},'sport','extract',vision,{text:'设备上显示 HRV RMSSD 42.7 ms，运动心率62'}).fields,{});
    assert.deepEqual(journalOutput({fields:{fiber:5,waterMl:250,caffeineMg:80}},'food','extract',vision,{text:'一杯咖啡和一碗蔬菜'}).fields,{});
    assert.deepEqual(journalOutput({fields:{inBedTime:'23:00',inBedDate:'2026-12-07',sleepLatencyMinutes:30}},'sleep','extract',vision,{text:'照片看起来很困'}).fields,{});
  }
  assert.deepEqual(journalOutput({fields:{screenMinutes:0}},'focus','extract',false).fields,{});
  assert.deepEqual(journalOutput({fields:{stressScore:null,socialMinutes:0}},'mood','extract',false,{text:'社交总时长0分钟'}).fields,{socialMinutes:0});
  assert.equal(supportsMeasurement('stressScore',80,{text:'压力20，疲劳80'}),false);
  assert.equal(supportsMeasurement('waterMl',250,{text:'water 250 kg'}),false);
  assert.equal(supportsMeasurement('hrvSdnnMs',42.7,{text:'SDNN 42.7 bpm'}),false);
  assert.equal(supportsMeasurement('stressScore',80,{text:'压力20到80'}),false);
  assert.equal(supportsMeasurement('napMinutes',0,{text:'没有记录午睡'}),false);
});

test('explicit Chinese/English units and short answers retain true zero and exact device precision',()=>{
  for(const [key,value,text] of [
    ['stressScore',0,'压力零分'],['moodScore',80,'mood score 80'],['socialMinutes',90,'社交总时长一点五小时'],
    ['waterMl',250,'饮水0.25升'],['wearHours',2,'设备佩戴时长120分钟'],['hrvSdnnMs',42.73,'HRV SDNN 42.73 ms'],
    ['firstContactTime','18:10','首次社交时间下午6点10分'],['inBedDate','2026-12-07','上床日期2026-12-07'],
  ] as const)assert.equal(supportsMeasurement(key,value,{text}),true,`${key} ${text}`);
  assert.equal(supportsMeasurement('fatigueScore',0,{text:'0',lastQuestion:'fatigueScore'}),true);
  assert.equal(supportsMeasurement('stressScore',0,{text:'0',lastQuestion:'fatigueScore'}),false);
  assert.equal(supportsMeasurement('napMinutes',0,{text:'今天没有午睡'}),true);
  for(const [key,value]of Object.entries({restingHrBpm:60.5,hrvSdnnMs:1001,wearHours:25}))assert.throws(()=>journalOutput({fields:{[key]:value}},'sport','extract',false,{text:JSON.stringify({[key]:value})}));
  assert.throws(()=>journalOutput({fields:{inBedDate:'2026-02-30'}},'sleep','extract',false,{text:'inBedDate:2026-02-30'}));
});

test('supplemental daily durations cannot overwrite the primary activity duration in early drafts',()=>{
  const early=clientModules()['journal-guidance.js'].early;
  assert.equal(early('sport','久坐8小时，跑步30分钟').fields.durationMinutes,30);
  assert.equal(early('focus','屏幕3小时，我想专注读书25分钟').fields.durationMinutes,25);
  assert.equal(early('sport','设备佩戴12小时').fields.durationMinutes,undefined);
});

test('null patches preserve prior values; only a named explicit clear command can clear a field',()=>{
  const modules=clientModules(),current={mood:'平静',stressScore:35,fatigueScore:20};
  const prepare=(text:string,body:object,vision=false)=>{
    const output=journalOutput(body,'mood','extract',vision,{text});
    return modules['ai-journal.js'].sanitize(output,'mood',{text,current,image:vision});
  };
  for(const text of ['不知道压力','不要清空压力','clear the notes']) {
    const result=prepare(text,{fields:{stressScore:null},clearFields:['stressScore']});
    assert.equal(result.fields.stressScore,undefined);assert.equal(result.clearFields.length,0);
    assert.equal({...current,...result.fields}.stressScore,35);
  }
  const clear=prepare('清空压力',{fields:{stressScore:null},clearFields:['stressScore','fatigueScore']});
  assert.deepEqual(Array.from(clear.clearFields),['stressScore']);
  const mixed=prepare('清空压力，疲劳20分',{fields:{stressScore:null,fatigueScore:20},clearFields:['stressScore','fatigueScore']});
  assert.deepEqual(Array.from(mixed.clearFields),['stressScore']);assert.equal(mixed.fields.fatigueScore,20);
  const photo=prepare('清空压力',{fields:{stressScore:null},clearFields:['stressScore']},true);
  assert.equal(photo.clearFields.length,0);
  const zero=prepare('压力0分',{fields:{stressScore:0}});
  assert.equal(zero.fields.stressScore,0);assert.equal(zero.clearFields.length,0);
  assert.equal(current.stressScore,35);
});

test('explicit in-bed and out-of-bed roles never invent onset, waking or a sleep interval',()=>{
  const modules=clientModules(),early=modules['journal-guidance.js'].early,sanitize=modules['ai-journal.js'].sanitize;
  const recordDate='2026-12-08';
  const current={bedtime:'00:30',wakeTime:'07:30'};
  for(const text of ['上床23:00 起床07:00','23:00上床，07:00起床','上床23:00','起床07:00','went to bed 23:00, got up 07:00']) {
    const draft=early('sleep',text,{recordDate});
    assert.equal(draft.fields.bedtime,undefined,text);assert.equal(draft.fields.wakeTime,undefined,text);
    assert.equal(Object.keys(draft.dates).length,0,text);
    // Even if a model incorrectly proposes a sleep interval, only the explicit roles may update it.
    const result=sanitize({fields:{bedtime:'23:00',wakeTime:'07:00'}},'sleep',{text,recordDate,current});
    assert.equal(result.fields.bedtime,undefined,text);assert.equal(result.fields.wakeTime,undefined,text);
    assert.equal(Object.keys(result.sleepDates).length,0,text);
    assert.deepEqual({...current,...result.fields},current,text);
  }
  for(const text of ['上床23:00，入睡23:30，醒来07:00，起床07:20','23:00上床，23:30入睡，07:00醒来，07:20起床']) {
    const draft=early('sleep',text,{recordDate});
    assert.equal(draft.fields.bedtime,'23:30');assert.equal(draft.fields.wakeTime,'07:00');
    const result=sanitize({fields:{bedtime:'23:00',wakeTime:'07:20'}},'sleep',{text,recordDate});
    assert.equal(result.fields.bedtime,'23:30');assert.equal(result.fields.wakeTime,'07:00');
  }
  const partial=sanitize({fields:{bedtime:'23:00',wakeTime:'07:20'}},'sleep',{text:'上床23:00，醒来07:10',recordDate,current});
  assert.equal(partial.fields.bedtime,undefined);assert.equal(partial.fields.wakeTime,'07:10');
  const legacy=early('sleep','睡了11点到7点',{recordDate});
  assert.equal(legacy.fields.bedtime,'23:00');assert.equal(legacy.fields.wakeTime,'07:00');
});

test('Chinese spoken clocks keep four sleep roles, half-hours, quarters and midnight',()=>{
  const modules=clientModules(),guidance=modules['journal-guidance.js'];
  const recordDate='2026-12-08';
  const text='晚上十一点半上床，十一点四十五分睡着，早上七点醒来，七点十分起床';
  const expected={inBedTime:'23:30',bedtime:'23:45',wakeTime:'07:00',outOfBedTime:'07:10'};
  const output=journalOutput({fields:expected},'sleep','extract',false,{text});
  assert.deepEqual(output.fields,expected);
  const client=modules['ai-journal.js'].sanitize(output,'sleep',{text,recordDate});
  assert.deepEqual({...client.fields},expected);
  const draft=guidance.early('sleep',text,{recordDate});
  assert.equal(draft.fields.bedtime,'23:45');assert.equal(draft.fields.wakeTime,'07:00');
  for(const [clock,expectedClock] of [['凌晨十二点','00:00'],['凌晨十二点半','00:30'],['晚上十一点一刻','23:15'],['早上七点三刻','07:45'],['早上零七点二刻','07:30']] as const){
    for(const key of ['bedtime','wakeTime']) {
      const role=key==='bedtime'?'入睡':'醒来';
      assert.equal(guidance.explicitSleepClock(`${role}${clock}`,key),expectedClock);
      assert.equal(guidance.explicitSleepClock(`${clock}${role}`,key),expectedClock);
    }
    assert.equal(supportsMeasurement('inBedTime',expectedClock,{text:`上床${clock}`}),true);
    assert.equal(supportsMeasurement('outOfBedTime',expectedClock,{text:`${clock}起床`}),true);
  }
  const onlyNew=guidance.early('sleep','晚上十一点半上床，早上七点一刻起床',{recordDate});
  assert.equal(onlyNew.fields.bedtime,undefined);assert.equal(onlyNew.fields.wakeTime,undefined);
  assert.equal(supportsMeasurement('inBedTime','07:15',{text:'晚上十一点半上床，早上七点一刻起床'}),false);
  assert.equal(supportsMeasurement('outOfBedTime','23:30',{text:'晚上十一点半上床，早上七点一刻起床'}),false);
});
