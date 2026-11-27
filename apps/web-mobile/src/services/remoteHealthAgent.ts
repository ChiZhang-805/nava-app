import type { HealthAgentContext } from './healthAgent';
import { Capacitor } from '@capacitor/core';
import { supabase } from './supabaseClient';
import { installationId } from './remotePush';
import { isDemoMode } from './demo';
import { buildReminderOccurrences, type ReminderPreferences, type ReminderEvidence } from './independentReminders';

export const healthAgentKinds = ['breakfast','lunch','dinner','sleep','exercise','intake','record','todo','pet_food','pet_exercise','pet_rest'];
const acknowledgedPlans = new Map<string, { signature: string; at: number }>();
/** Server owns smart slots only after it acknowledges this device's handoff.
 * An offline refresh preserves ownership, instead of creating duplicate alarms.
 */
export async function syncRemoteHealthAgent(userId: string, preferences: ReminderPreferences, evidence: ReminderEvidence, context: HealthAgentContext | null): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'ios' || isDemoMode()) return false;
  const key = `nava.health-agent-remote:${userId}:${installationId()}`;
  const plan = buildReminderOccurrences(preferences,evidence,new Date(),14,224).filter(p => healthAgentKinds.includes(p.kind) && preferences[p.kind].mode === 'smart')
    .flatMap(p => {
      if(p.kind==='todo') {
        const task=context?.tasks?.filter(t=>t.date===p.date&&!t.completed&&(!t.at||Date.parse(t.at)>Date.now())).sort((a,b)=>(a.at??'z').localeCompare(b.at??'z'))[0];
        if(!task)return [];
        if(task.at) {const at=new Date(task.at);if(at<=new Date())return [];return [{kind:p.kind,date:p.date,at:at.toISOString()}];}
      }
      return [{kind:p.kind,date:p.date,at:p.at.toISOString()}];
    });
  const locale=window.localStorage.getItem('nava.locale')||navigator.language;
  const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const signature=JSON.stringify({plan,locale,timezone,contextAvailable:!!context});
  const previous=acknowledgedPlans.get(key);
  if(previous?.signature===signature && Date.now()-previous.at<5*60_000)return true;
  try {
    const updated=await supabase.from('push_device_tokens').update({locale,timezone,last_seen_at:new Date().toISOString()}).eq('user_id',userId).eq('installation_id',installationId());
    if(updated.error)throw updated.error;
    const {data,error}=await supabase.rpc('sync_health_agent_plan',{p_installation:installationId(),p_plan:plan});
    if(error)throw error;
    const remote=data===true;
    if(remote)acknowledgedPlans.set(key,{signature,at:Date.now()});
    else acknowledgedPlans.delete(key);
    window.localStorage.setItem(key,String(remote));
    return remote;
  } catch {
    return window.localStorage.getItem(key)==='true';
  }
}
