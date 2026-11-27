/** Bounded, evidence-based suggestions shared by iOS scheduling and the server.
 * Missing logs are never missing intake.
 * Policy thresholds select gentle suggestions; they are not clinical targets.
 */
export type AgentMeal = { date: string; meal: 'breakfast' | 'lunch' | 'dinner'; time?: string; foods: string; calories: number | null; protein: number | null };
export type AgentSleep = { date: string; bedtime: string; minutes?: number | null };
export type AgentActivity = { date: string; time?: string; minutes: number | null; steps: number | null; recovering?: boolean };
export type AgentTask = { id: string; title: string; date: string; at?: string; completed: boolean; minutes?: number | null };
export type AgentPet = { id: string; name: string; busyUntil: string | null; today: string[] };
export type HealthAgentContext = { date: string; name: string; diet: string; sleeps: AgentSleep[]; meals: AgentMeal[];
  now?: string; activities?: AgentActivity[]; hydration?: { date: string; ml: number | null }[];
  tasks?: AgentTask[]; pets?: AgentPet[]; careHistory?: {kind:string;date:string;time:string}[]; loggedKinds?: string[] };
export type HealthAgentAdvice = { title: string; body: string; reason: string; evidenceDates: string[] };
export const agentNumber = (value: unknown): number | null => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : null;
};
export function agentClock(value: unknown) {
  if (typeof value !== 'string') return null;
  const match = value.match(/(?:^|T)([0-2]\d:[0-5]\d)/);
  return match && Number(match[1].slice(0, 2)) < 24 ? match[1] : null;
}
export function agentShiftDate(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10);
}
const late = (time: string) => { const clock = agentClock(time); return clock !== null && (clock >= '23:30' || clock < '05:00'); };
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const fruit = /苹果|梨|香蕉|橙|橘|莓|猕猴桃|桃|瓜|葡萄|apple|pear|banana|orange|berr|kiwi|peach|melon|grape/i;

export function healthAgentAdvice(kind: string, context: HealthAgentContext | null, date: string, locale: 'zh' | 'en'): HealthAgentAdvice | null {
  if (!context || context.date !== date) return null; // Never repeat today's inference tomorrow.
  const zh = locale === 'zh';
  const name = context.name.trim().slice(0, 20) || (zh ? '你' : 'you');
  const answer = (title: string, body: string, reason: string, evidenceDates = [date]) => ({title, body, reason, evidenceDates});
  if (kind === 'todo') {
    const now = context.now ? Date.parse(context.now) : NaN;
    const task = context.tasks?.filter(t => t.date === date && !t.completed && (!t.at || !Number.isFinite(now)
      || (Date.parse(t.at) <= now && Date.parse(t.at) >= now-30*60_000))).sort((a,b) => (a.at ?? 'z').localeCompare(b.at ?? 'z'))[0];
    if (!task) return null;
    const minutes = Math.min(10, Math.max(1, Math.round(task.minutes || 10)));
    return answer(zh ? '先做一件小事' : 'One small task first', zh
      ? `「${task.title.slice(0,40)}」还未标记完成。纳瓦咪陪${name}先做 ${minutes} 分钟；如果已经做完，点开勾选就好。`
      : `“${task.title.slice(0,40)}” is still open. Try ${minutes} minutes with Nava, or mark it done if you have already finished.`, 'open_task');
  }
  if (kind.startsWith('pet_')) {
    const care = ({pet_food:'food',pet_exercise:'exercise',pet_rest:'rest'} as Record<string,string>)[kind];
    // Both friends' care counts. Busy, sleeping or already cared-for pets are not nagged.
    const now = context.now ? Date.parse(context.now) : NaN;
    if (!Number.isFinite(now)) return null;
    const pet = context.pets?.filter(p => !p.today.includes(care) && (!p.busyUntil || Date.parse(p.busyUntil) <= now)).sort((a,b)=>a.id.localeCompare(b.id))[0];
    if (!pet) return null;
    const activity = care === 'food' ? (zh ? '在「喂食」里选一份南瓜小食' : 'choose Pumpkin in Feed')
      : care === 'exercise' ? (zh ? '在「运动」里用逗猫棒陪它玩 5 分钟' : 'choose Feather for 5 minutes of play')
      : (zh ? '在「休息」里选「好好睡一觉」' : 'choose Sleep in Rest');
    return answer(zh ? `陪${pet.name}一小会儿` : `A moment with ${pet.name}`, zh
      ? `今天还没有${care==='food'?'喂食':care==='exercise'?'运动':'休息'}安排。${name}有空时，可以${activity}；好友安排过就不用重复啦。`
      : `No ${care} activity is logged for your shared pet today. When convenient, ${activity}; no need to repeat care your friend has arranged.`, `pet_${care}`);
  }
  if (kind === 'record') {
    if (!context.loggedKinds) return null; // Read failure is not an empty day.
    const missing = [['sleep','睡眠','sleep'],['food','饮食','meal'],['sport','运动','activity'],['mood','心情','mood']].filter(([k]) => !context.loggedKinds!.includes(k));
    if (!missing.length) return null;
    return answer(zh ? '给今天补一小笔' : 'A small check-in', zh
      ? `今天还没有${missing.map(x=>x[1]).join('、')}记录。纳瓦咪想请${name}先补一项：${missing[0][0]==='sleep'?'填上昨晚大约几点睡、几点醒':missing[0][0]==='food'?'写下最近一餐的菜名，或选一张餐食照片':missing[0][0]==='sport'?'同步 Apple 健康，或记下今天走路的大约时长':'选一个现在的心情'}。没记不代表没做，不用补造数据。`
      : `Today has no ${missing.map(x=>x[2]).join(', ')} log yet. Add one real ${missing[0][2]} entry when convenient; missing logs do not mean you did nothing.`, 'missing_logs');
  }
  if (kind === 'intake') {
    const water = context.hydration?.find(w=>w.date===date);
    if (!water || water.ml === null) return null;
    return answer(zh ? '顺手核对一下饮水' : 'Check your water log', zh
      ? `今天已记饮水 ${Math.round(water.ml)} 毫升。${name}如果还喝过别的水，可以顺手补记；现在口渴、且没有限水要求的话，纳瓦咪建议先倒半杯水，慢慢喝。`
      : `${Math.round(water.ml)} ml of water is logged today. Add any unlogged water. If thirsty and not on a fluid restriction, pour half a glass and sip slowly.`, 'logged_water_check');
  }
  if (kind === 'exercise') {
    const today = context.activities?.find(a=>a.date===date);
    if (!today) return answer(zh?'把今天的活动记下来':'Log today’s movement', zh
      ? `还没有今天的运动记录。纳瓦咪想请${name}先同步 Apple 健康；如果散过步，也可以手动记下大约走了几分钟。`
      : 'No activity is logged today. Sync Apple Health, or add the approximate length of a walk you took.', 'missing_activity_log');
    if (today.recovering) return answer(zh?'今天先留点恢复时间':'Make room for recovery', zh
      ? `今天的记录提到仍在恢复。纳瓦咪希望${name}先暂停追加训练，花 1 分钟记录现在的不适和恢复感受。`
      : 'Your latest activity log says you are still recovering. Pause extra training and take one minute to update how you feel.', 'activity_recovery');
    if (today.minutes === null || today.minutes >= 30) return null;
    const sleep = context.sleeps.filter(s=>s.date>=agentShiftDate(date,-1)&&s.date<=date).sort((a,b)=>b.date.localeCompare(a.date))[0];
    const gentle = sleep?.minutes != null && sleep.minutes < 360;
    return answer(zh?'留一点轻松活动时间':'A little gentle movement', zh
      ? `今天已记运动 ${Math.round(today.minutes)} 分钟。${gentle?'最近一晚记录的睡眠较短，':''}身体舒服、有空的话，纳瓦咪想陪${name}在家附近慢走 ${gentle?5:10} 分钟，不用追求速度。`
      : `${Math.round(today.minutes)} activity minutes are logged today. If you feel well and have time, take an easy ${gentle?5:10}-minute walk with Nava; no pace target.`, gentle?'gentle_after_short_sleep':'gentle_activity');
  }
  if (kind === 'sleep') {
    const byDay = new Map(context.sleeps.filter(s => s.date >= agentShiftDate(date, -6) && s.date <= date).map(s => [s.date, s]));
    const latest = [...byDay.values()].sort((a, b) => b.date.localeCompare(a.date))[0];
    if (!latest || latest.date < agentShiftDate(date, -1)) return null;
    if (!late(latest.bedtime)) {
      if (latest.minutes == null || latest.minutes >= 360) return null;
      return answer(zh?'今晚留一点安静时间':'A quiet moment tonight', zh
        ? `最近一晚已记睡眠约 ${Math.round(latest.minutes/6)/10} 小时。纳瓦咪希望${name}今晚提前 20 分钟收起屏幕，读两页轻松的书，困了再上床。`
        : `Your latest sleep log shows about ${Math.round(latest.minutes/6)/10} hours. Put screens away 20 minutes earlier tonight and read a couple of easy pages; go to bed when sleepy.`, 'short_logged_sleep',[latest.date]);
    }
    let streak = 0;
    while (streak < 7 && late(byDay.get(agentShiftDate(latest.date, -streak))?.bedtime ?? '')) streak++;
    const basis = streak >= 3 ? (zh ? `最近连续 ${streak} 天的记录都睡得较晚。` : `Your last ${streak} consecutive daily logs show late bedtimes. `)
      : (zh ? `最近一晚记录的入睡时间是 ${latest.bedtime}。` : `Your latest logged bedtime was ${latest.bedtime}. `);
    return { title: zh ? '纳瓦咪陪你准备休息' : 'Wind down with Nava',
      body: basis + (zh ? `纳瓦咪希望${name}今晚比平时提前 20 分钟放下手机、调暗灯光，困了再上床。` : `Nava suggests putting your phone away and dimming the lights 20 minutes earlier tonight; go to bed when sleepy.`),
      reason: streak >= 3 ? 'consecutive_late_sleep' : 'recent_late_sleep', evidenceDates: [latest.date] };
  }
  if (!['breakfast', 'lunch', 'dinner'].includes(kind)) return null;
  // Unknown allergy/medical restrictions must not be guessed away.
  const dietTokens = context.diet.split(/[、,，;]/).map(s => s.trim()).filter(Boolean);
  if (dietTokens.some(s => !['none', 'light', 'high_protein', 'low_carb', 'plant_based', '无特殊偏好', '清淡少油', '素食植物性'].includes(s))) return null;
  const meals = context.meals.filter(m => m.date >= agentShiftDate(date, -7) && m.date <= date);
  const order = { breakfast: 0, lunch: 1, dinner: 2 };
  const earlier = meals.filter(m => m.date < date || order[m.meal] < order[kind as AgentMeal['meal']]);
  const last = earlier.sort((a, b) => b.date.localeCompare(a.date) || order[b.meal] - order[a.meal])[0];
  if (!last || last.date < agentShiftDate(date, -1)) return null;
  if (!/low_carb/.test(context.diet) && /油炸|炸鸡|炸薯|薯条|炸串|炸鱼|fried chicken|fries|deep.fried/i.test(last.foods)) return answer(
    zh ? '今天换个清爽口味' : 'A fresh flavour today',
    zh ? `${last.date === agentShiftDate(date,-1) ? '昨天' : '上一餐'}的饮食记录里有油炸食物。平时能吃水果的话，今天不妨来一小碗新鲜水果捞，给熟悉的饭菜添点清爽。`
      : 'Your recent meal log includes fried food. If fruit suits you, a small fresh fruit bowl could add a refreshing change alongside your usual meals.',
    'logged_fried_food', [last.date]);
  const label = ({ breakfast: ['早餐', 'breakfast'], lunch: ['午餐', 'lunch'], dinner: ['晚餐', 'dinner'] } as const)[kind as AgentMeal['meal']][zh ? 0 : 1];
  const prior = earlier.filter(m => m.meal === last.meal && m.date < last.date && m.calories != null && m.calories > 0);
  if (last.calories != null && prior.length >= 3 && last.calories > mean(prior.map(m => m.calories!)) * 1.35) {
    return { title: zh ? `${label}换个清爽做法` : `A lighter preparation for ${label}`,
      body: zh ? `上一餐记录的热量高于你近期同餐水平。纳瓦咪建议${name}${label}选清蒸或炖煮的菜，酱汁另放，主食照常吃，不必跳过一餐。` : `Your last logged meal had more energy than your recent meals of the same type. For ${label}, try a steamed or stewed dish with sauce on the side. Keep your usual staple; no need to skip a meal.`,
      reason: 'higher_logged_meal_energy', evidenceDates: [last.date, ...prior.map(m => m.date)] };
  }
  // A small recorded amount is an opportunity to vary a meal, not proof of deficiency.
  if (last.protein != null && last.protein < 10 && last.calories != null && last.calories >= 200) {
    const plant = /plant_based|素食/.test(context.diet);
    return { title: zh ? `${label}添一份蛋白质食物` : `A protein food for ${label}`,
      body: zh ? `上一餐已记录的蛋白质约 ${Math.round(last.protein)} 克。平时能吃的话，纳瓦咪希望${name}${label}加${plant ? '一小份豆腐' : '一个鸡蛋或一小份豆腐'}，和原来的饭菜一起吃。` : `Your last meal log estimated ${Math.round(last.protein)} g protein. If these foods suit you, Nava suggests ${plant ? 'a small serving of tofu' : 'an egg or a small serving of tofu'} alongside your usual ${label}.`,
      reason: 'small_logged_meal_protein', evidenceDates: [last.date] };
  }
  if (/奶茶|可乐|汽水|甜饮|milk tea|cola|soda/i.test(last.foods)) return answer(zh ? `${label}的饮料换个选择` : `A drink choice for ${label}`, zh
    ? `上一餐记录里有甜饮。纳瓦咪建议${name}${label}点一杯白水或无糖茶，想喝甜饮时也可以先选小杯。`
    : `Your last meal log includes a sweet drink. For ${label}, Nava suggests water or unsweetened tea; if you want a sweet drink, try a small size.`, 'logged_sweet_drink',[last.date]);
  if (kind === 'dinner' && !/蔬菜|青菜|白菜|包菜|西兰花|菠菜|番茄|黄瓜|胡萝卜|vegetable|broccoli|spinach|cabbage|tomato|carrot/i.test(last.foods)) return answer(zh?'晚餐添一小碟蔬菜':'A vegetable side for dinner',zh
    ? `上一餐的菜名里还没看到蔬菜。平时能吃的话，纳瓦咪希望${name}晚餐添一小碟清炒青菜；如果已经安排了，就不用额外加。`
    : 'Your last meal description does not mention vegetables. If they suit you, add a small side of stir-fried greens at dinner; if already planned, there is no need to add more.', 'vegetables_not_in_meal_log',[last.date]);
  if (kind === 'lunch' && !/low_carb/.test(context.diet) && earlier.filter(m => m.date >= agentShiftDate(date, -1)).every(m => !fruit.test(m.foods))) {
    return { title: zh ? '午餐后的一小步' : 'A small step after lunch',
      body: zh ? `最近的饮食记录里还没看到水果。平时能吃苹果的话，纳瓦咪希望${name}今天午餐后吃一个小苹果；如果已经吃过，就按原计划来。` : `Your recent meal logs do not mention fruit. If apples suit you, Nava suggests a small apple after lunch today. If you already had fruit, keep your usual plan.`,
      reason: 'fruit_not_in_recent_logs', evidenceDates: [last.date] };
  }
  return null;
}
