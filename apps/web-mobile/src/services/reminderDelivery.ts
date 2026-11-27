import { Capacitor } from "@capacitor/core";
import { buildNotificationStory } from '../../../../backend/supabase/functions/_shared/notification-story';
import { healthAgentAdvice, type HealthAgentContext } from './healthAgent';
import { LocalNotifications } from "@capacitor/local-notifications";
import { supabase } from "./supabaseClient";
import { getJournalRecords } from './journal';
import { demoTodaySnapshot, isDemoMode } from "./demo";
import { flushPendingNotificationPreferences, notificationPermissionState } from "./notifications";
import { buildReminderOccurrences, localReminderDate, reminderChangeEvent, reminderEvidence, reminderKinds, reminderLabels, reminderOccurrenceId, reminderTarget, reminderTypes, resolveReminderPreferences, resolveReminderSchedule, validReminderTime, type ReminderKind, type ReminderPreference, type ReminderPreferences, type ReminderEvidence, type ReminderHistory } from "./independentReminders";

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
const demoKey = (userId: string) => `nava-demo-reminders:${userId}`;
export async function loadReminderPreferences(userId: string): Promise<ReminderPreferences> {
  if (isDemoMode()) {
    const saved = JSON.parse(localStorage.getItem(demoKey(userId)) || "null");
    const defaults = resolveReminderPreferences([], zone());
    return Object.fromEntries(reminderKinds.map((kind) => [kind, { ...defaults[kind], ...saved?.[kind] }])) as ReminderPreferences;
  }
  // Drain legacy pending writes first, so an old queued mood setting cannot
  // overwrite a newly saved independent setting after reconnecting.
  await flushPendingNotificationPreferences(userId);
  const { data, error } = await supabase.from("notification_preferences")
    .select("notification_type,enabled,local_time,timezone,timing_mode").eq("user_id", userId)
    .in("notification_type", [...Object.values(reminderTypes), "nutrition"]);
  if (error) throw new Error("提醒设置读取失败，请联网后重试。");
  return resolveReminderPreferences(data ?? [], zone());
}
export async function saveReminderPreference(userId: string, kind: ReminderKind, preference: ReminderPreference) {
  if (!reminderKinds.includes(kind) || !validReminderTime(preference.localTime)) throw new Error("请选择有效的提醒时间。");
  const next = { ...preference, enabled: preference.enabled === true, timezone: zone(), mode: preference.mode === "smart" ? "smart" as const : "fixed" as const };
  if (isDemoMode()) {
    const current = await loadReminderPreferences(userId);
    localStorage.setItem(demoKey(userId), JSON.stringify({ ...current, [kind]: next }));
  } else {
    await flushPendingNotificationPreferences(userId);
    const { data, error } = await supabase.from("notification_preferences").upsert({
      user_id: userId, notification_type: reminderTypes[kind], enabled: next.enabled,
      local_time: next.localTime, timing_mode: next.mode, timezone: next.timezone, updated_at: new Date().toISOString(),
    }, { onConflict: "user_id,notification_type" }).select("enabled,local_time,timezone,timing_mode").single();
    if (error || !data || data.enabled !== next.enabled || data.local_time?.slice(0, 5) !== next.localTime || data.timing_mode !== next.mode) {
      throw new Error("尚未确认提醒设置保存成功，请重新读取核对后重试。");
    }
  }
  window.dispatchEvent(new CustomEvent(reminderChangeEvent, { detail: { userId, kind, preference: next } }));
  return next;
}
export async function loadReminderEvidence(userId: string, date: string) {
  if (isDemoMode()) {
    const snapshot = demoTodaySnapshot(date);
    return { ...reminderEvidence(date, snapshot.mood, snapshot.nutrition as unknown as Record<string, unknown> | null), exercise: snapshot.exercise != null, focus: snapshot.focusMinutes > 0, face: snapshot.face != null };
  }
  const [mood, diet, exercise, focus, face, journal] = await Promise.all([
    supabase.from("mood_records").select("record_date,mood_score").eq("user_id", userId).eq("record_date", date).maybeSingle(),
    supabase.from("nutrition_records").select("record_date,breakfast_items,breakfast_time,lunch_items,lunch_time,dinner_items,dinner_time").eq("user_id", userId).eq("record_date", date).maybeSingle(),
    supabase.from("exercise_records").select("steps,exercise_minutes,self_rating").eq("user_id", userId).eq("record_date", date).maybeSingle(),
    supabase.from("focus_records").select("total_minutes").eq("user_id", userId).eq("record_date", date),
    supabase.from("face_records").select("overall_score").eq("user_id", userId).eq("record_date", date),
    getJournalRecords(userId,date,date),
  ]);
  if ([mood, diet, exercise, focus, face].some((result) => result.error)) throw new Error("未能核对今天的记录，提醒暂缓，联网后重试。");
  const evidence={ ...reminderEvidence(date, mood.data, diet.data), exercise: exercise.data != null && [exercise.data.steps, exercise.data.exercise_minutes, exercise.data.self_rating].some((v) => v != null), focus: (focus.data ?? []).some((row) => row.total_minutes > 0), face: (face.data ?? []).some((row) => row.overall_score != null) };
  for(const r of journal){
    if(r.category==='food'){
      const meal=({早餐:'breakfast',午餐:'lunch',晚餐:'dinner'} as const)[String(r.data.meal) as '早餐'|'午餐'|'晚餐'];if(meal)evidence[meal]=true;
    }else if(r.category!=='sleep')evidence[r.category==='sport'?'exercise':r.category]=true;
  }
  return evidence;
}

let historyCache: { key: string; expires: number; value: Promise<ReminderHistory> } | null = null;
export async function loadEffectiveReminderPreferences(userId: string, preferences: ReminderPreferences, date: string, context: HealthAgentContext | null = null) {
  if (!reminderKinds.some((kind) => preferences[kind].enabled && preferences[kind].mode === "smart")) return preferences;
  if (isDemoMode()) return resolveReminderSchedule(preferences, {}, date);
  const key = `${userId}:${date}`;
  if (!historyCache || historyCache.key !== key || historyCache.expires < Date.now()) {
    const value = (async () => {
      const start = new Date(`${date}T12:00:00`); start.setDate(start.getDate() - 14);
      const read = (table: string, fields: string) => supabase.from(table).select(fields).eq("user_id", userId).gte("record_date", localReminderDate(start)).lt("record_date", date).order("record_date", { ascending: true }).limit(100);
      const sources = await Promise.all([
        read("nutrition_records", "record_date,breakfast_time,lunch_time,dinner_time"),
        read("sleep_records", "record_date,sleep_start"), read("mood_records", "record_date,created_at"),
        read("exercise_records", "record_date,created_at"), read("focus_records", "record_date,started_at"), read("face_records", "record_date,created_at"),
      ]);
      if (sources.some((source) => source.error)) throw new Error("智能提醒读取失败，请重试。");
      const history: ReminderHistory = {};
      const add = (kind: ReminderKind, day: string, raw: unknown, timestamp = false) => {
        if (typeof raw !== "string") return;
        let time = raw.slice(0, 5);
        if (timestamp) {
          const at = new Date(raw);
          // Backfills/imports are not observations of a person's daily habit.
          if (!Number.isFinite(at.getTime()) || localReminderDate(at) !== day) return;
          time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
        }
        if (validReminderTime(time)) (history[kind] ??= []).push({ date: day, time });
      };
      const rows = sources.map((source) => source.data as unknown as Array<Record<string, unknown>>);
      rows[0].forEach((row) => { for (const kind of ["breakfast", "lunch", "dinner"] as const) add(kind, String(row.record_date), row[`${kind}_time`]); });
      rows[1].forEach((row) => add("sleep", String(row.record_date), row.sleep_start));
      (["mood", "exercise", "focus", "face"] as const).forEach((kind, index) => rows[index + 2].forEach((row) => add(kind, String(row.record_date), row[kind === "focus" ? "started_at" : "created_at"], true)));
      return history;
    })();
    historyCache = { key, expires: Date.now() + 5 * 60_000, value };
    void value.catch(() => { if (historyCache?.value === value) historyCache = null; });
  }
  const history = { ...await historyCache.value };
  if (context) {
    history.sleep = context.sleeps.map(s => ({ date: s.date, time: s.bedtime }));
    for (const meal of ['breakfast', 'lunch', 'dinner'] as const) history[meal] = context.meals.filter(m => m.meal === meal && m.time).map(m => ({ date: m.date, time: m.time! }));
  }
  if(context?.activities)history.exercise=context.activities.filter(a=>a.time).map(a=>({date:a.date,time:a.time!}));
  for(const kind of ['pet_food','pet_exercise','pet_rest'] as const) {
    if(context?.careHistory)history[kind]=context.careHistory.filter(e=>e.kind===kind).map(e=>({date:e.date,time:e.time}));
  }
  const stable=resolveReminderSchedule(preferences, history, date);
  // Secondary slots follow this person's meal / wind-down rhythm when there is no own history.
  const offset=(time:string,delta:number,min:number,max:number)=>{const total=Math.max(min,Math.min(max,Number(time.slice(0,2))*60+Number(time.slice(3))+delta));return `${String(Math.floor(total/60)).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`;};
  const anchors = {intake:offset(stable.lunch.localTime,140,9*60,20*60),record:offset(stable.sleep.localTime,-60,18*60,22*60),pet_food:offset(stable.breakfast.localTime,65,8*60,20*60),pet_exercise:offset(stable.exercise.localTime,30,9*60,21*60),pet_rest:offset(stable.sleep.localTime,-30,20*60,22*60)};
  for(const kind of ['intake','record','pet_food','pet_exercise','pet_rest'] as const)if(stable[kind].mode==='smart'&&new Set(history[kind]?.map(e=>e.date)).size<3)stable[kind]={...stable[kind],localTime:anchors[kind]};
  // Explicit task times are user intent, not a habit to smooth.
  if(context && preferences.todo.mode==='smart') {
    const task=context.tasks?.filter(t=>!t.completed&&t.date===date&&t.at&&Date.parse(t.at)>Date.now()).sort((a,b)=>a.at!.localeCompare(b.at!))[0];
    if(task?.at){const at=new Date(task.at); if(Number.isFinite(at.getTime()))stable.todo={...stable.todo,localTime:`${String(at.getHours()).padStart(2,'0')}:${String(at.getMinutes()).padStart(2,'0')}`};}
  }
  return stable;
}
function reminderFallback(kind: ReminderKind, locale: "zh" | "en") {
  const messages: Record<ReminderKind, [string,string]> = {
    sleep:["纳瓦咪陪你把屏幕放下、灯光调暗，读两页轻松的书，困了再上床。","Put screens away, dim the lights, and read a couple of easy pages. Go to bed when sleepy."],
    breakfast:["吃过早餐的话，写下菜名或选一张照片；还没吃就按自己的安排来。","If you have had breakfast, add its dishes or a photo; otherwise keep your own plan."],
    lunch:["午餐吃了什么？纳瓦咪想帮你记下菜名和大约吃了多少，方便时补一笔。","When convenient, log your lunch dishes and roughly how much you ate."],
    dinner:["晚餐吃过的话，记下菜名和大约吃了多少；没记不代表没有吃。","If you have had dinner, add the dishes and approximate portions. A missing log is not a missed meal."],
    exercise:["散过步或做过运动的话，记下大约几分钟，也可以先同步 Apple 健康。","Log the approximate length of a walk or workout, or sync Apple Health."],
    focus:["纳瓦咪陪你选一件小事，先专注 10 分钟，结束后再决定要不要继续。","Choose one small task with Nava and focus for 10 minutes, then decide whether to continue."],
    mood:["花半分钟选一个现在的心情，再写一句让你有这种感受的小事。","Take half a minute to choose a feeling and note one thing behind it."],
    face:["方便的话，在光线均匀的位置留一条面部状态记录；不想拍也可以略过。","If convenient, add a face check-in in even lighting; feel free to skip it."],
    intake:["喝过水的话，顺手补记杯数或毫升数；纳瓦咪会按真实记录帮你回顾。","If you have had water, add the cups or millilitres so Nava can review your actual log."],
    record:["纳瓦咪陪你看一眼今天的记录，选一件确实做过、还没记的小事补上就好。","Review today's logs with Nava and add one thing you really did but have not logged."],
    todo:["打开今日待办，勾掉已完成的事；还没开始的，先选一件做 10 分钟。","Open today's to-dos and check off completed tasks, then try one remaining task for 10 minutes."],
    pet_food:["有空时看看咪友空间；纳瓦咪空闲、今天还没喂过的话，可以选一份南瓜小食。","Check Miyou Space when free. If your pet is idle and has not been fed today, choose Pumpkin."],
    pet_exercise:["想陪纳瓦咪玩时，先看看好友的安排；小猫空闲的话，可以用逗猫棒玩 5 分钟。","Check your friend's care plans first. If your pet is idle, try 5 minutes with Feather."],
    pet_rest:["准备休息时，也可以看看咪友空间；小猫空闲且还没安排休息的话，选「好好睡一觉」。","When winding down, check Miyou Space; if your pet is idle with no rest planned, choose Sleep."],
  };
  return messages[kind][locale==='zh'?0:1];
}
export function reminderMessage(kind: ReminderKind, date: string, locale: "zh" | "en", context: HealthAgentContext | null = null) {
  const label = reminderLabels[kind][locale === "zh" ? 0 : 1];
  const advice = healthAgentAdvice(kind, context, date, locale);
  return {
    id: reminderOccurrenceId(kind, date), category: ["intake", "breakfast", "lunch", "dinner"].includes(kind) ? "nutrition" as const : (["record","todo","pet_food","pet_exercise","pet_rest"].includes(kind) ? "system" as const : kind as "mood" | "sleep" | "exercise" | "focus" | "face"),
    source: "system" as const, createdAt: new Date().toISOString(),
    title: `${label}${locale === "zh" ? (kind === "sleep" || kind === "focus" || kind === "face" || kind === "exercise" ? "提醒" : "记录提醒") : " reminder"}`,
    body: reminderFallback(kind, locale),
    ...(advice ? { title: advice.title, body: advice.body } : {}),
    target: { ...reminderTarget(kind), article: buildNotificationStory(
      ["intake", "breakfast", "lunch", "dinner"].includes(kind) ? 'nutrition' : ['sleep','exercise','mood','focus','face'].includes(kind) ? kind as 'sleep' | 'exercise' | 'mood' | 'focus' | 'face' : 'system',
      advice?.body ?? reminderFallback(kind, locale), locale, advice?.reason ?? (kind === 'todo' ? 'open_task' : undefined)) },
  };
}

// One native writer, including cleanup: late requests may never resurrect a
// disabled reminder or leak the previous account's notifications after logout.
let nativeTail: Promise<unknown> = Promise.resolve();
export function cancelSavedReminder(userId: string, kind: ReminderKind, date?: string) {
  const task = nativeTail.catch(() => undefined).then(async () => {
    if (!Capacitor.isNativePlatform()) return;
    const pending = await LocalNotifications.getPending();
    const owned = pending.notifications.filter((item) => item.extra?.independentReminder && item.extra.userId === userId && item.extra.reminderKind === kind && (!date || item.extra.scheduledDate === date));
    if (owned.length) await LocalNotifications.cancel({ notifications: owned.map(({ id }) => ({ id })) });
  });
  nativeTail = task;
  return task;
}
export function reconcileNativeReminders(userId: string, preferences: ReminderPreferences | null, evidence: ReminderEvidence | null, locale: "zh" | "en", isCurrent: () => boolean = () => true, context: HealthAgentContext | null = null) {
  const task = nativeTail.catch(() => undefined).then(async () => {
    if (!Capacitor.isNativePlatform()) return;
    if (preferences && !isCurrent()) return;
    const pending = await LocalNotifications.getPending();
    if (preferences && !isCurrent()) return;
    const owned = pending.notifications.filter((item) => [41001, 41003, 41004, 41005].includes(item.id) || (item.extra?.independentReminder && (preferences !== null || item.extra.userId === userId)));
    if (!preferences || !evidence) {
      if (owned.length) await LocalNotifications.cancel({ notifications: owned.map(({ id }) => ({ id })) });
      return;
    }
    if (!isCurrent() || await notificationPermissionState() !== "granted") return;
    const now = new Date();
    const capacity = Math.max(0, Math.min(56, 64 - (pending.notifications.length - owned.length)));
    const notifications = buildReminderOccurrences(preferences, evidence, now).filter(p=>!(context?.date===p.date && preferences[p.kind].mode==='smart' && ['record','intake','todo','pet_food','pet_exercise','pet_rest','exercise'].includes(p.kind) && !healthAgentAdvice(p.kind,context,p.date,locale))).slice(0, capacity).map(({ kind, date, at, id }) => {
      const message = reminderMessage(kind, date, locale, preferences[kind].mode === 'smart' ? context : null);
      return { id, title: message.title, body: message.body, schedule: { at, repeats: false, allowWhileIdle: true }, extra: {
        independentReminder: true, userId, reminderKind: kind, scheduledDate: date, scheduledAt: at.getTime(), localTime: preferences[kind].localTime, notificationId: message.id, category: message.category,
        destination: `${message.target.tab}/${message.target.module ?? ""}/${message.target.view ?? ""}`, article: message.target.article,
      } };
    });
    const unchanged = new Set<number>();
    for (const item of owned) {
      const extra = item.extra;
      if (!extra?.independentReminder || extra.userId !== userId) continue;
      const desired = notifications.find((next) => next.id === item.id);
      if (desired && desired.extra.scheduledAt === extra.scheduledAt && desired.title === item.title && desired.body === item.body) unchanged.add(item.id);
      // Do not cancel an Android alarm merely because Doze delayed it past its
      // nominal time. Explicit off/save still cancels it, and stale days expire.
      const kind = extra.reminderKind as ReminderKind;
      if (!desired && reminderKinds.includes(kind) && extra.scheduledDate === localReminderDate(now)
        && preferences[kind].enabled && preferences[kind].localTime === extra.localTime && !evidence[kind]) unchanged.add(item.id);
    }
    if (!isCurrent()) return;
    const obsolete = owned.filter((item) => !unchanged.has(item.id));
    if (obsolete.length) await LocalNotifications.cancel({ notifications: obsolete.map(({ id }) => ({ id })) });
    const added = notifications.filter((item) => !unchanged.has(item.id) && item.schedule.at > new Date());
    if (isCurrent() && added.length) await LocalNotifications.schedule({ notifications: added });
  });
  nativeTail = task;
  return task;
}
