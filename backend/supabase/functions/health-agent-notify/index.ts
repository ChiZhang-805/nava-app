import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.52.1';
import { agentShiftDate, healthAgentAdvice } from '../_shared/health-agent.ts';
import { makeHealthAgentContext } from '../_shared/health-agent-context.ts';
import { jsonResponse } from '../_shared/http.ts';
import { buildNotificationStory } from '../_shared/notification-story.ts';

// Only a short-lived, per-job database capability can run this internal worker.
Deno.serve(async req => {
  if(req.method!=='POST')return jsonResponse({error:'POST required'},{status:405});
  const body=await req.json().catch(()=>null);
  if(!body || typeof body.jobId!=='string' || typeof body.workerToken!=='string')return jsonResponse({error:'Invalid job'},{status:400});
  const url=Deno.env.get('SUPABASE_URL')!;
  const admin=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const {data:job,error}=await admin.from('health_agent_jobs').select('*').eq('id',body.jobId).eq('worker_token',body.workerToken).eq('state','processing').gt('lease_until',new Date().toISOString()).maybeSingle();
  if(error || !job)return jsonResponse({error:'Unauthorized job'},{status:401});
  // Rotate on claim: concurrent/replayed HTTP requests cannot both dispatch.
  const token=crypto.randomUUID();
  const claimed=await admin.from('health_agent_jobs').update({worker_token:token}).eq('id',job.id).eq('worker_token',body.workerToken).select('id');
  if(claimed.error || !claimed.data?.length)return jsonResponse({error:'Already claimed'},{status:409});
  const finish=async(state:string)=>{const result=await admin.from('health_agent_jobs').update({state,lease_until:null,updated_at:new Date().toISOString()}).eq('id',job.id).eq('worker_token',token);if(result.error)throw result.error;};
  try {
    const type=['breakfast','lunch','dinner'].includes(job.kind)?`nutrition_${job.kind}`:job.kind;
    const [profile,pref,devices]=await Promise.all([
      admin.from('profiles').select('username,diet_preference,onboarding_answers,health_data_consent,ai_personalization_consent').eq('id',job.user_id).maybeSingle(),
      admin.from('notification_preferences').select('enabled,timing_mode,timezone').eq('user_id',job.user_id).eq('notification_type',type).maybeSingle(),
      admin.from('push_device_tokens').select('locale,timezone').eq('user_id',job.user_id).eq('provider','apns').eq('enabled',true).eq('health_agent_enabled',true).is('invalidated_at',null).order('last_seen_at',{ascending:false}).limit(1),
    ]);
    if(profile.error||pref.error||devices.error)throw Error('Context read failed');
    const p=profile.data, answers=p?.onboarding_answers??{};
    const consent=(value:unknown,fallback:unknown)=>typeof value==='boolean'?value:fallback===true;
    if(!p || !consent(p.health_data_consent,answers.healthDataConsent) || !consent(p.ai_personalization_consent,answers.aiPersonalizationConsent)
      || !pref.data?.enabled || pref.data.timing_mode!=='smart' || !devices.data?.length){await finish('skipped');return jsonResponse({skipped:true});}
    const now=new Date(), timezone=devices.data[0].timezone||pref.data.timezone||'Asia/Shanghai';
    const date=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
    const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:timezone,hour:'2-digit',hourCycle:'h23'}).format(now));
    if(date!==job.local_date || hour<7 || hour>=23 || now.getTime()-Date.parse(job.scheduled_at)>30*60_000){await finish('skipped');return jsonResponse({skipped:true});}
    const read=(table:string,fields:string)=>admin.from(table).select(fields).eq('user_id',job.user_id).gte('record_date',agentShiftDate(date,-14)).lte('record_date',date).order('record_date');
    const [sleeps,meals,journal,activities,tasks,moods,links]=await Promise.all([
      read('sleep_records','record_date,sleep_start,sleep_duration_minutes'),
      read('nutrition_records','record_date,breakfast_time,lunch_time,dinner_time,breakfast_items,lunch_items,dinner_items,hydration_ml'),
      read('journal_entries','category,record_date,fields,created_at').in('category',['sleep','food','sport']),
      read('exercise_records','record_date,exercise_minutes,steps,recovery_status,has_injury'),
      admin.from('tasks').select('id,title,scheduled_date,reminder_at,completed,estimated_minutes').eq('user_id',job.user_id).eq('category','todo').eq('scheduled_date',date).limit(100),
      read('mood_records','record_date'),
      admin.from('miyou_links').select('id').or(`user_a.eq.${job.user_id},user_b.eq.${job.user_id}`).eq('status','accepted').eq('blocked_by','{}').limit(20),
    ]);
    if(sleeps.error||meals.error||journal.error||activities.error||tasks.error||moods.error||links.error)throw Error('Records unavailable');
    type Row=Record<string,unknown>;
    const context=makeHealthAgentContext(date,p,(sleeps.data??[]) as unknown as Row[],(meals.data??[]) as unknown as Row[],((journal.data??[]) as unknown as Row[]).map(r=>({category:String(r.category),recordDate:String(r.record_date),data:r.fields as Row,createdAt:String(r.created_at)})),(activities.data??[]) as unknown as Row[], tasks.data??[]);
    context.now=now.toISOString();
    if((moods.data as unknown as Row[] | null)?.some(r=>r.record_date===date))context.loggedKinds?.push('mood');
    const moodJournal=await read('journal_entries','record_date').eq('category','mood').eq('record_date',date).limit(1);
    if(moodJournal.error)throw Error('Check-in state unavailable');
    if(moodJournal.data?.length)context.loggedKinds?.push('mood');
    if(job.kind.startsWith('pet_')) {
      const ids=(links.data??[]).map(l=>l.id);
      context.pets=[];
      if(ids.length) {
        const [pets,care,catalog]=await Promise.all([
          admin.from('miyou_pets').select('link_id,name,timezone').in('link_id',ids).not('accepted_at','is',null),
          admin.from('miyou_care_events').select('link_id,item_id,started_at,ends_at').in('link_id',ids).gte('ends_at',new Date(now.getTime()-48*3600000).toISOString()).limit(1000),
          admin.from('miyou_care_catalog').select('id,kind'),
        ]);
        if(pets.error||care.error||catalog.error)throw Error('Pet state unavailable');
        const day=(stamp:string,zone:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(stamp));
        context.pets=(pets.data??[]).map(pet=>{const events=(care.data??[]).filter(e=>e.link_id===pet.link_id);return {
          id:pet.link_id,name:pet.name,busyUntil:events.filter(e=>Date.parse(e.ends_at)>now.getTime()).sort((a,b)=>b.ends_at.localeCompare(a.ends_at))[0]?.ends_at??null,
          today:events.filter(e=>day(e.started_at,pet.timezone)===day(now.toISOString(),pet.timezone)||day(e.ends_at,pet.timezone)===day(now.toISOString(),pet.timezone)).map(e=>(catalog.data??[]).find(c=>c.id===e.item_id)?.kind??''),
        };});
      }
    }
    if(['breakfast','lunch','dinner'].includes(job.kind)&&context.meals.some(m=>m.date===date&&m.meal===job.kind)){await finish('skipped');return jsonResponse({skipped:true});}
    const locale=devices.data[0].locale?.startsWith('zh')?'zh':'en';
    const advice=healthAgentAdvice(job.kind,context,date,locale);
    if(!advice){await finish('skipped');return jsonResponse({skipped:true});}
    const reserved=await admin.rpc('reserve_health_agent_delivery',{p_job:job.id,p_token:token});
    if(reserved.error)throw reserved.error;
    if(!reserved.data){await finish('skipped');return jsonResponse({skipped:true});}
    const id=`reminder:${date}:${job.kind}`;
    const category=['breakfast','lunch','dinner','intake'].includes(job.kind)?'nutrition':['sleep','exercise'].includes(job.kind)?job.kind:'system';
    const target=job.kind.startsWith('pet_')?{tab:'today',view:'friend-space'}:job.kind==='todo'?{tab:'today',view:'today-todos'}:job.kind==='record'?{tab:'record'}:{tab:'record',module:job.kind==='sleep'?'sleep':job.kind==='exercise'?'exercise':'diet',view:['breakfast','lunch','dinner'].includes(job.kind)?`editor-${job.kind}`:'editor'};
    const {error:saveError}=await admin.from('user_notifications').upsert({user_id:job.user_id,id,category,source:'contextual',title:advice.title,body:advice.body,target:{...target,article:buildNotificationStory(category as 'nutrition'|'sleep'|'exercise'|'system',advice.body,locale,advice.reason)}}, {onConflict:'user_id,id',ignoreDuplicates:true});
    if(saveError)throw saveError;
    const response=await fetch(`${url}/functions/v1/push-dispatch`,{method:'POST',signal:AbortSignal.timeout(15000),headers:{'content-type':'application/json','x-nava-push-secret':Deno.env.get('NAVA_PUSH_DISPATCH_SECRET')??''},body:JSON.stringify({userId:job.user_id,notificationId:id,healthAgent:true})});
    const result=await response.json();
    if(!response.ok || result.failed>0)throw Error('Push delivery failed');
    await finish('done');return jsonResponse({processed:true});
  } catch {
    // The cron lease retries briefly, then expires; never dump personal context.
    await admin.from('health_agent_jobs').update({lease_until:new Date(Date.now()+60_000).toISOString()}).eq('id',job.id).eq('worker_token',token);
    return jsonResponse({error:'Delivery deferred'},{status:503});
  }
});
