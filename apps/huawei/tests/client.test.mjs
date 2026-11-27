import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const platform = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(platform, 'entry/src/main/ets/domain');
const output = path.join(platform, 'build/portable-test');
fs.mkdirSync(output, { recursive: true });
const files = ['Models', 'Journal', 'NavaClient'];
const program = ts.createProgram(files.map(name => path.join(source, `${name}.ts`)), { noEmit:true, strict:true, target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.ESNext, moduleResolution:ts.ModuleResolutionKind.Bundler, skipLibCheck:true });
const diagnostics = ts.getPreEmitDiagnostics(program);
assert.deepEqual(diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [], 'Portable domain TypeScript must typecheck; this is not ArkTS/Hvigor validation');
for (const name of files) {
  const result = ts.transpileModule(fs.readFileSync(path.join(source, `${name}.ts`),'utf8'), { compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext} }).outputText;
  fs.writeFileSync(path.join(output,`${name}.mjs`),result.replace(/from '\.\/([A-Za-z]+)'/g, "from './$1.mjs'"));
}
const { NavaClient } = await import(pathToFileURL(path.join(output,'NavaClient.mjs')).href);
const { makeDraft, localDate, recordSummary, durationLabel } = await import(pathToFileURL(path.join(output,'Journal.mjs')).href);
const projectionSource=fs.readFileSync(path.resolve(platform,'../../backend/supabase/functions/_shared/journal-daily-inputs.ts'),'utf8');
fs.writeFileSync(path.join(output,'projection.mjs'),ts.transpileModule(projectionSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText);
const {projectJournalDaily}=await import(pathToFileURL(path.join(output,'projection.mjs')).href);
const configuration = {url:'https://wxteapvwagvhhtrjrbim.supabase.co',anonKey:'test-public-key'};
const recordId = '123e4567-e89b-42d3-a456-426614174000';
const session = (expires=3600,user='owner') => ({access_token:`token-${user}`,refresh_token:`refresh-${user}`,expires_in:expires,user:{id:user,email:`${user}@example.test`}});
const ok = value => ({status:200,text:JSON.stringify(value)});
const failure = (status,code) => ({status,text:JSON.stringify({code,message:'private server diagnostic must not appear'})});
const row = draft => ({id:draft.id,user_id:'owner',category:draft.category,record_date:draft.recordDate,fields:draft.data,focus:draft.focus||null,version:1,created_at:'2026-11-26T12:32:00Z',updated_at:'2026-11-26T12:32:00Z',source:'manual',estimated:false});
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
function harness(handler=()=>ok([]),loginSession=session()) {
  const calls=[];
  const client=new NavaClient(configuration,{async send(request){
    calls.push(request);
    if(request.path.includes('auth-account-status'))return ok({eligible:true});
    if(request.path.endsWith('grant_type=password'))return ok(loginSession);
    if(request.path.startsWith('/rest/v1/profiles'))return ok([{id:loginSession.user.id}]);
    return handler(request,calls);
  }});
  return {client,calls,login:()=>client.signIn('owner@example.test','not-a-real-password')};
}

test('six categories use real journal keys and no invented score or timestamps',()=>{
  const samples=[['mood','轻松',''],['face','眼周放松',''],['food','黄瓜虾仁炒蛋','晚餐'],['focus','阅读论文','61'],['sport','散步','35'],['sleep','23:10','07:30']];
  for(const [category,primary,secondary]of samples){
    const draft=makeDraft(recordId,category,'2026-01-20',primary,secondary,'');
    assert.equal(draft.source,'manual');assert.equal(draft.estimated,false);
    assert.ok(Object.keys(draft.data).length>0);
    assert.ok(!('score' in draft.data));assert.ok(!('createdAt' in draft));
  }
  const sleep=makeDraft(recordId,'sleep','2026-01-20','23:10','07:30','');
  assert.equal(sleep.data.bedDate,'2026-01-19'); assert.equal(sleep.data.wakeDate,'2026-01-20');
  assert.equal(durationLabel(425),'7小时5分钟'); assert.equal(durationLabel(61),'1小时1分钟');
});
test('reject invalid dates, future records, missing values and invalid durations',()=>{
  for(const args of [ ['focus','2026-01-20','阅读','0',''],['focus','2026-01-20','阅读','721',''],['sleep','2026-01-20','25:00','07:10',''],['food','2026-02-30','晚餐','',''],['mood','2999-01-01','开心','',''],['mood','2026-01-20','','',''],['food','2026-01-20','面包','夜宵','']])assert.throws(()=>makeDraft(recordId,...args));
  assert.match(localDate(),/^\d{4}-\d{2}-\d{2}$/);
});
test('saved sleep and manual focus retain values through the actual backend daily projection',()=>{
  const sleep=makeDraft(recordId,'sleep','2026-01-20','23:10','07:30','');
  const focus=makeDraft(recordId,'focus','2026-01-20','阅读','61','');
  const projected=projectJournalDaily([row(sleep),row(focus)]);
  assert.equal(projected.sleep_records[0].sleep_duration_minutes,500);
  assert.equal(projected.focus_records[0].total_minutes,61);
  assert.equal(projected.focus_records[0].completed_sessions,0);
  assert.equal(focus.focus.provenance,'self-reported');assert.equal(focus.focus.plannedMs,null);
  assert.equal('startedAt' in focus.focus,false);assert.equal('endedAt' in focus.focus,false);
});
test('login requests account eligibility; authenticated reads are owner-filtered and ordered',async()=>{
  const h=harness();await h.login();await h.client.journalPage(50);
  assert.equal(h.calls[0].path,'/functions/v1/auth-account-status');
  const read=h.calls.at(-1);assert.match(read.path,/user_id=eq.owner/);assert.match(read.path,/record_date.desc,created_at.desc,id.asc/);assert.match(read.path,/offset=50/);
  assert.equal(read.headers.Authorization,'Bearer token-owner');assert.equal(read.headers.apikey,'test-public-key');
});
test('reject cross-account rows instead of displaying another account data',async()=>{
  const h=harness(()=>ok([{user_id:'other'}]));await h.login();await assert.rejects(h.client.journalPage(),/记录响应无效/);
});
test('server save receives stable UUID/timezone and confirmed row only',async()=>{
  const draft=makeDraft(recordId,'focus','2026-01-20','阅读','61','');
  const h=harness(request=>ok(row(JSON.parse(request.body).p_record)));await h.login();
  assert.equal((await h.client.saveJournal(draft,null,'Asia/Shanghai')).id,recordId);
  const body=JSON.parse(h.calls.at(-1).body);assert.equal(body.p_record.id,recordId);assert.equal(body.p_expected_version,null);assert.equal(body.p_timezone,'Asia/Shanghai');
  assert.equal(recordSummary(row(draft)),'阅读 · 1小时1分钟');
});
test('only PGRST202 uses legacy RPC; network/server/constraint errors never retry saves',async()=>{
  const draft=makeDraft(recordId,'mood','2026-01-20','轻松','','');
  for(const [status,code,expected]of [[404,'PGRST202',2],[403,'42501',1],[500,'unexpected',1],[400,'23514',1]]){
    let saves=0;const h=harness(request=>{if(request.path.includes('/rpc/')){saves++;return saves===1?failure(status,code):ok(row(draft));}return ok([]);});await h.login();
    if(expected===2)assert.equal((await h.client.saveJournal(draft,null,'Asia/Shanghai')).id,recordId);
    else await assert.rejects(h.client.saveJournal(draft,null,'Asia/Shanghai'));
    assert.equal(saves,expected);
  }
  const h=harness(()=>{throw Error('offline');});await h.login();await assert.rejects(h.client.saveJournal(draft,null,'UTC'),/网络/);
  assert.equal(h.calls.filter(r=>r.path.includes('/rpc/')).length,1);
});
test('late login cannot resurrect a logged-out session',async()=>{
  const gate=deferred();let pending=false;
  const client=new NavaClient(configuration,{async send(request){if(request.path.includes('auth-account-status'))return ok({});if(request.path.includes('grant_type=password')){pending=true;return gate.promise;}return ok([]);}});
  const signing=client.signIn('owner@example.test','password');await new Promise(r=>setImmediate(r));assert.equal(pending,true);
  client.clearSession();gate.resolve(ok(session()));await assert.rejects(signing,/取消/);assert.equal(client.currentUser(),null);
});
test('late private reads cannot escape after logout',async()=>{
  const gate=deferred();const h=harness(()=>gate.promise);await h.login();const reading=h.client.journalPage();
  h.client.clearSession();gate.resolve(ok([]));await assert.rejects(reading,/取消/);
});
test('expired concurrent requests share one refresh and retain private data boundary',async()=>{
  const gate=deferred();let refreshes=0;
  const h=harness(request=>{if(request.path.includes('grant_type=refresh_token')){refreshes++;return gate.promise;}return ok([]);},session(0));
  await h.login();const reads=[h.client.journalPage(),h.client.journalPage()];await new Promise(r=>setImmediate(r));assert.equal(refreshes,1);
  gate.resolve(ok(session()));await Promise.all(reads);assert.equal(refreshes,1);
});
test('401 retries once after refresh; repeated 401 ends session without fake empty data',async()=>{
  let refreshes=0,reads=0;const h=harness(request=>{if(request.path.includes('grant_type=refresh_token')){refreshes++;return ok(session());}reads++;return failure(401,'expired');});
  await h.login();await assert.rejects(h.client.journalPage());assert.equal(refreshes,1);assert.equal(reads,2);assert.equal(h.client.currentUser(),null);
});
test('invalid refresh returning 400 clears unusable credentials',async()=>{
  const h=harness(()=>failure(400,'refresh_token_not_found'),session(0));await h.login();
  await assert.rejects(h.client.journalPage());assert.equal(h.client.currentUser(),null);
});
test('unconfirmed response versions, dates and malformed JSON cannot signal saved',async()=>{
  const draft=makeDraft(recordId,'mood','2026-01-20','轻松','','');
  for(const changed of [{version:undefined},{version:null},{version:0},{version:1.5},{record_date:'2026-01-21'}]){
    const h=harness(()=>ok({...row(draft),...changed}));await h.login();await assert.rejects(h.client.saveJournal(draft,null,'UTC'),/尚未确认/);
  }
  const h=harness(()=>({status:200,text:'a private invalid response'}));await h.login();await assert.rejects(h.client.journalPage(),error=>error.message==='服务返回内容无效，请重试');
});
test('rate limits retain session, expose no provider/private error text, and never auto-retry',async()=>{
  let reads=0;const h=harness(()=>{reads++;return failure(429,'rate_limit');});await h.login();await assert.rejects(h.client.journalPage(),error=>error.message==='操作频繁，请稍后再试');assert.equal(reads,1);assert.ok(h.client.currentUser());
});
