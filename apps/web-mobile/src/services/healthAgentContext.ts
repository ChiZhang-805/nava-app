import { miyouRpc, type MiyouState, type PetState } from './miyou';
import { supabase } from './supabaseClient';
import { loadProfile } from './profile';
import { onboardingAnswers, resolveConsentFlag } from './consent';
import { getJournalRecords } from './journal';
import { demoTodaySnapshot, isDemoMode } from './demo';
import { agentShiftDate, type HealthAgentContext } from './healthAgent';
import { makeHealthAgentContext } from '../../../../backend/supabase/functions/_shared/health-agent-context.ts';

/** Authenticated, minimum necessary data. No photos, diaries or face records. */
export async function loadHealthAgentContext(userId: string, date: string, includePets = false): Promise<HealthAgentContext | null> {
  const profile = await loadProfile(userId);
  const answers = onboardingAnswers(profile?.onboarding_answers);
  if (!resolveConsentFlag(profile?.health_data_consent, answers?.healthDataConsent)
    || !resolveConsentFlag(profile?.ai_personalization_consent, answers?.aiPersonalizationConsent)) return null;
  const start = agentShiftDate(date, -14);
  const read = (table: string, fields: string) => supabase.from(table).select(fields).eq('user_id', userId).gte('record_date', start).lte('record_date', date).order('record_date');
  const demo = isDemoMode() ? demoTodaySnapshot(date) : null;
  const [sleep, diet, journal, activity, tasks, mood] = await Promise.all([
    demo ? { data: demo.sleep ? [demo.sleep] : [], error: null } : read('sleep_records', 'record_date,sleep_start,sleep_duration_minutes'),
    demo ? { data: demo.nutrition ? [demo.nutrition] : [], error: null } : read('nutrition_records', 'record_date,breakfast_time,lunch_time,dinner_time,breakfast_items,lunch_items,dinner_items,hydration_ml'),
    getJournalRecords(userId, start, date, ['sleep','food','sport']),
    demo ? {data:demo.exercise?[demo.exercise]:[],error:null} : read('exercise_records','record_date,exercise_minutes,steps,recovery_status,has_injury'),
    demo ? {data:[],error:null} : supabase.from('tasks').select('id,title,scheduled_date,reminder_at,completed,estimated_minutes').eq('user_id',userId).eq('category','todo').gte('scheduled_date',date).lte('scheduled_date',agentShiftDate(date,13)).limit(100),
    demo ? {data:demo.mood?[demo.mood]:[],error:null} : read('mood_records','record_date'),
  ]);
  if (sleep.error || diet.error || activity.error || tasks.error || mood.error) throw Error('Health reminder context unavailable');
  const context = makeHealthAgentContext(date, profile as unknown as Record<string, unknown>, (sleep.data ?? []) as unknown as Record<string, unknown>[], (diet.data ?? []) as unknown as Record<string, unknown>[], journal, (activity.data ?? []) as unknown as Record<string,unknown>[], tasks.data ?? []);
  if((mood.data as unknown as {record_date:string}[] | null)?.some(r=>r.record_date===date))context.loggedKinds?.push('mood');
  if(!demo) {
    const checkin=await supabase.from('journal_entries').select('record_date').eq('user_id',userId).eq('category','mood').eq('record_date',date).limit(1);
    if(checkin.error)throw checkin.error;
    if(checkin.data?.length)context.loggedKinds?.push('mood');
    if (includePets) {
    const state = await miyouRpc<MiyouState>('state');
    context.careHistory=[];
    context.pets = await Promise.all((state.friends ?? []).filter(f=>f.status==='accepted'&&!f.blocked&&f.pet?.accepted_at).slice(0,20).map(async f=>{
      const pet=await miyouRpc<PetState>('pet',{linkId:f.id});
      for(const event of pet.history) {
        const at=new Date(event.started_at), kind=state.catalog?.find(item=>item.id===event.item_id)?.kind;
        if(kind&&Number.isFinite(at.getTime()))context.careHistory!.push({kind:`pet_${kind==='food'?'food':kind==='rest'?'rest':'exercise'}`,date:`${at.getFullYear()}-${String(at.getMonth()+1).padStart(2,'0')}-${String(at.getDate()).padStart(2,'0')}`,time:`${String(at.getHours()).padStart(2,'0')}:${String(at.getMinutes()).padStart(2,'0')}`});
      }
      return {id:f.id,name:pet.pet.name,busyUntil:pet.active?.ends_at??null,today:pet.today};
    }));
    }
  }
  return context;
}
