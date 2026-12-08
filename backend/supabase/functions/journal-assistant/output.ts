type Category = "mood" | "food" | "focus" | "sport" | "sleep" | "face";
export const extractionFields: Record<Category, string[]> = {
  mood: ["mood", "reason", "intensity", "reasonTags", "notes", "moodScore", "stressScore", "fatigueScore", "firstContactTime", "socialMinutes"],
  food: ["meal", "foods", "portion", "mealTime", "selfAssessment", "notes", "calories", "protein", "carbs", "fat", "fiber", "waterMl", "caffeineMg"],
  focus: ["task", "durationMinutes", "notes", "dayActivityStartTime", "screenMinutes"],
  sport: ["activity", "durationMinutes", "notes", "intensity", "recovery", "startTime", "endTime", "steps", "sedentaryMinutes", "restingHrBpm", "hrvSdnnMs", "wearHours"],
  sleep: ["bedtime", "wakeTime", "quality", "notes", "inBedTime", "inBedDate", "bedDate", "wakeDate", "outOfBedTime", "outOfBedDate", "sleepLatencyMinutes", "wasoMinutes", "napMinutes"],
  face: ["feeling", "eyeArea", "skinAppearance", "captureMode", "notes"],
};
const fields = extractionFields;
const extraNumbers: Record<string, [number, number, boolean?]> = {
  moodScore:[0,100], stressScore:[0,100], fatigueScore:[0,100], socialMinutes:[0,1440],
  fiber:[0,1000], waterMl:[0,20000], caffeineMg:[0,5000], screenMinutes:[0,1440], sedentaryMinutes:[0,1440],
  restingHrBpm:[1,300,true], hrvSdnnMs:[0,1000], wearHours:[0,24], sleepLatencyMinutes:[0,1440], wasoMinutes:[0,1440], napMinutes:[0,1440],
};
const aliases: Record<string, string> = {
  moodScore:'心情(?:评分|分数)?|mood(?: score)?',stressScore:'压力(?:评分|程度)?|stress(?: score)?',fatigueScore:'疲劳(?:评分|程度)?|fatigue(?: score)?',
  socialMinutes:'社交(?:总时长|时长)?|social(?: time)?',fiber:'膳食纤维|纤维|fiber',waterMl:'饮水量|饮水|喝水|water',caffeineMg:'咖啡因|caffeine',
  screenMinutes:'屏幕(?:总时长|时长|时间)?|screen(?: time)?',sedentaryMinutes:'久坐(?:总时长|时长)?|sedentary(?: time)?',
  restingHrBpm:'静息心率|resting(?: heart rate| hr)',hrvSdnnMs:'(?:HRV\\s*)?SDNN',wearHours:'(?:设备)?佩戴(?:总时长|时长)?|wear(?: time| hours)?',
  sleepLatencyMinutes:'入睡前清醒(?:时长)?|入睡潜伏期|入睡用时|sleep latency',wasoMinutes:'夜醒(?:总时长|时长)?|夜间清醒|waso|awake after sleep onset',napMinutes:'午睡(?:总时长|时长)?|小睡|nap(?: time)?',
  firstContactTime:'(?:当天)?首次社交(?:时间)?|first social contact',dayActivityStartTime:'(?:当天)?开始(?:活动|工作)|day activity start',
  inBedTime:'上床(?:时间)?|in-bed time',outOfBedTime:'起床(?:时间)?|out-of-bed time',
  inBedDate:'上床日期|in-bed date',bedDate:'入睡日期|sleep-onset date',wakeDate:'醒来日期|waking date',outOfBedDate:'起床日期|out-of-bed date',
};
type Evidence = {text?:string; lastQuestion?:string};
const numberPattern = '[零〇一二两三四五六七八九十百千\\d]+(?:[.点][零〇一二两三四五六七八九\\d]+)?';
function spokenNumber(text: string): number {
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
  const digits: Record<string,number> = {零:0,〇:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
  const scales: Record<string,number> = {十:10,百:100,千:1000};
  const [whole, fraction] = text.split(/[.点]/);
  let total=0, digit=0;
  for (const char of whole) { if (char in digits) digit=digits[char]; else { total+=(digit||1)*(scales[char]||0);digit=0; } }
  return total+digit+(fraction ? Number('0.'+[...fraction].map(c=>digits[c]??c).join('')) : 0);
}
/** Only the explicit current utterance may support new measurements, never the
 * model's explanation, current-form snapshot, image pixels or reference values.
 * Unrecognized phrasing stays editable manually instead of inventing a value. */
export function supportsMeasurement(key: string, value: unknown, evidence: Evidence = {}): boolean {
  if (!Object.hasOwn(aliases,key)) return true;
  const input = String(evidence.text || '').slice(0,4000).replace(/：/g,':');
  const label = new RegExp(`${key}|${aliases[key]}`,'ig');
  const clauses = input.split(/[，,;；。\n]/).filter(Boolean);
  if (evidence.lastQuestion === key && input && clauses.length === 1) clauses.unshift(`${key}:${input}`);
  for (const clause of clauses) {
    if (/不是|不确定|谁的|例如|假如|假设|比如|(?:\bnot\b|\bexample\b|\bif\b)|[?？]/i.test(clause)) continue;
    label.lastIndex=0;
    for (const match of clause.matchAll(label)) {
      const tail = clause.slice((match.index || 0)+match[0].length).replace(/^[\s"':=]*(?:是|为|有|约|大概|共|总共|用了|共计|自评|评分)?\s*/, '');
      if (value===0 && /^(?:socialMinutes|screenMinutes|sedentaryMinutes|napMinutes|waterMl|caffeineMg)$/.test(key) &&
        (/(?:没(?:有)?|无|\bno)\s*$/i.test(clause.slice(0,match.index)) || /^(?:没有|无|none\b)/i.test(tail))) return true;
      if (/Date$/.test(key)) { if (typeof value === 'string' && tail.startsWith(value) && /^\d{4}-\d{2}-\d{2}$/.test(value)) return true; continue; }
      if (/Time$/.test(key)) {
        const periods='下午|傍晚|晚上|晚间|夜里|夜间|昨晚|昨夜|今晚|前晚|凌晨|清晨|早上|上午|今早|今晨|半夜|中午';
        const time=`(?:(${periods})\\s*)?([零〇一二两三四五六七八九十\\d]{1,3})(?::([0-9]{1,2})|[点时](?!间|长)(?:(半|一刻|二刻|三刻)|([零〇一二两三四五六七八九十\\d]{1,3})分?)?)`;
        const raw=new RegExp(`^${time}`).exec(tail)||new RegExp(`${time}\\s*(?:才|就|时)?$`).exec(clause.slice(0,match.index));
        if (raw) {
          const prefix=input.slice(0,input.indexOf(clause)+(match.index||0)).split(/[。;；\n]/).at(-1)||'';
          const period=raw[1]||[...prefix.matchAll(new RegExp(periods,'g'))].at(-1)?.[0]||'';
          const clockNumber=(text:string)=>text.includes('十')?spokenNumber(text):Number([...text].map(char=>spokenNumber(char)).join(''));
          let hour=clockNumber(raw[2]);
          const quarters:Record<string,number>={半:30,一刻:15,二刻:30,三刻:45};
          const minute=raw[3]?Number(raw[3]):raw[5]?clockNumber(raw[5]):(quarters[raw[4]]||0);
          if (/晚上|晚间|夜里|夜间|昨晚|昨夜|今晚|前晚/.test(period)) { if(hour===12)hour=0;else if(hour>=6&&hour<12)hour+=12; }
          else if (/下午|傍晚/.test(period)&&hour<12)hour+=12;
          else if (/凌晨|清晨|早上|上午|今早|今晨|半夜/.test(period)&&hour===12)hour=0;
          else if (period==='中午'&&hour<4)hour+=12;
          if (hour<24&&minute<60&&`${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}`===value)return true;
        }
        continue;
      }
      const found=new RegExp(`^(${numberPattern})\\s*(小时|钟头|hours?|hrs?|分钟|分|minutes?|mins?|毫升|ml|升|litres?|liters?|l|毫克|mg|克|g|毫秒|ms|bpm|分)?`,'i').exec(tail);
      if (!found) continue;
      const remaining=tail.slice(found[0].length);
      if (/^\s*(?:到|至|还是|或者|~|～|\bto\b|\bor\b)/i.test(remaining)) continue;
      let number=spokenNumber(found[1]); const unit=(found[2]||'').toLowerCase();
      const units: Record<string,RegExp> = {fiber:/^(g|克)$/,waterMl:/^(ml|毫升|升|litres?|liters?|l)$/,caffeineMg:/^(mg|毫克)$/,hrvSdnnMs:/^(ms|毫秒)$/,restingHrBpm:/^bpm$/};
      if (unit && (units[key] && !units[key].test(unit) || /Score$/.test(key) && unit!=='分')) continue;
      if (unit && (/Minutes$/.test(key)||key==='wearHours') && !/^(小时|钟头|hours?|hrs?|分钟|分|minutes?|mins?)$/.test(unit)) continue;
      if (!unit && /^[a-z]/i.test(remaining.trim())) continue;
      if (/Minutes$/.test(key) && /^(小时|钟头|hours?|hrs?)$/.test(unit)) number*=60;
      if (key==='wearHours' && /^(分钟|分|minutes?|mins?)$/.test(unit)) number/=60;
      if (key==='waterMl' && /^(升|litres?|liters?|l)$/.test(unit)) number*=1000;
      if (typeof value === 'number' && Math.abs(value-number)<1e-8) return true;
    }
  }
  return false;
}
const record = (value: unknown): Record<string, unknown> | null => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const invalid = () => new Error("AI 返回的记录字段无效，请重试。");

/** Validate drafts before storing an AI run; this never saves a health record. */
export function journalOutput(value: unknown, category: Category, task: unknown, vision: boolean, evidence: Evidence = {}) {
  const body = record(value);
  if (!body) throw invalid();
  if (task === "estimate") {
    if (category !== "focus" || typeof body.minutes !== "number" || !Number.isFinite(body.minutes) || body.minutes < 1 || body.minutes > 480 || typeof body.reason !== "string" || body.reason.length > 160) throw invalid();
    return { minutes: body.minutes, reason: body.reason };
  }
  // Older clients also return fields. Other JSON actions (review/translation)
  // keep their existing object contracts and client validation.
  if (task !== "extract" && !vision && !Object.hasOwn(body, "fields")) return body;
  const source = record(body.fields) ?? (fields[category].some(key => Object.hasOwn(body, key)) ? body : null);
  if (!source) throw invalid();
  const safe: Record<string, unknown> = {};
  for (const key of fields[category]) {
    const item = source[key];
    if (item == null || item === "") continue;
    if (!supportsMeasurement(key,item,evidence)) continue;
    if (key === "reasonTags") {
      if (!Array.isArray(item) || item.length > 6 || item.some(tag => !["学习", "工作", "社交", "家庭", "身体", "其他"].includes(String(tag)))) throw invalid();
    } else if (extraNumbers[key]) {
      const [min,max,integer] = extraNumbers[key];
      if (typeof item !== 'number' || !Number.isFinite(item) || item<min || item>max || integer&&!Number.isInteger(item)) throw invalid();
    } else if (["durationMinutes", "calories", "protein", "carbs", "fat", "steps"].includes(key) || (category === "mood" && key === "intensity")) {
      const limit = key === "steps" ? 200000 : key === "intensity" ? 10 : key === "calories" ? 15000 : key === "durationMinutes" ? (category === "sport" ? 1440 : 720) : 2000;
      const min = key === "intensity" ? 1 : key === "durationMinutes" ? (category === "sport" ? .01 : .1) : 0;
      if (typeof item !== "number" || !Number.isFinite(item) || item < min || item > limit || (key === "steps" && !Number.isInteger(item))) throw invalid();
    } else if (typeof item !== "string" || item.length > 240) throw invalid();
    if ((/Time$/.test(key) || key==='bedtime') && (typeof item!=='string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(item))) throw invalid();
    if (/Date$/.test(key) && (typeof item!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(item) || !Number.isFinite(Date.parse(item)) || new Date(item).toISOString().slice(0,10)!==item)) throw invalid();
    safe[key] = item;
  }
  if (vision) {
    delete safe.notes;
    if (category === "face") delete safe.feeling;
    if (category === "food") { delete safe.meal; delete safe.mealTime; delete safe.selfAssessment; }
  }
  if (body.warnings != null && (!Array.isArray(body.warnings) || body.warnings.length > 4 || body.warnings.some(item => typeof item !== "string" || item.length > 240))) throw invalid();
  const output: Record<string, unknown> = { fields: safe, warnings: body.warnings ?? [], estimated: body.estimated === true || category === "food" && (vision || ["calories", "protein", "carbs", "fat"].some(key => safe[key] != null)) };
  if (body.clearFields != null) {
    if (!Array.isArray(body.clearFields) || body.clearFields.length>fields[category].length || body.clearFields.some(key=>typeof key!=='string')) throw invalid();
    const text=String(evidence.text||'').slice(0,4000);
    const clearAliases: Record<string,string> = {notes:'备注|补充|留给自己|notes?',reason:'原因|发生了什么|reason',quality:'醒来.{0,4}感受|quality',portion:'份量|分量|portion'};
    const explicit=!vision && /清空|删掉|删除|去掉|\b(clear|remove|delete)\b/i.test(text) && !/不要|别|不用|do not|don['’]t/i.test(text);
    const commands=text.split(/[，,;；。\n]|然后|并且|\band\b|\bthen\b/i).filter(clause=>/清空|删掉|删除|去掉|\b(clear|remove|delete)\b/i.test(clause));
    output.clearFields=explicit ? [...new Set(body.clearFields)].filter(key=>fields[category].includes(key)&&commands.some(clause=>new RegExp(`${key}|${aliases[key]||clearAliases[key]||'(?!)'}`,'i').test(clause))) : [];
  }
  if (category === "mood") {
    const emotion = record(body.emotion);
    if (emotion) {
      if (!["explicit", "inferred", "uncertain"].includes(String(emotion.basis)) || typeof emotion.evidence !== "string" || emotion.evidence.length > 240) throw invalid();
      output.emotion = { basis: emotion.basis, evidence: emotion.evidence, acousticEvidence: "", needsConfirmation: true };
    }
  }
  return output;
}
