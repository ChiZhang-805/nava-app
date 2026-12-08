/* 字段语义契约。类型、单位、枚举、长度仍从catalog读取；本文件只补充含义/来源/边界。 */
__fluffyModules["journal-guidance.js"] = (() => {
    "use strict";
    const C = __fluffyModules["catalog.js"], S = __fluffyModules["sleep-time.js"];
    const GUIDE = Object.freeze({
        sport: {
            activity: ["本次实际做的运动名称；示例不构成允许值清单。", "用户描述", "不放时间、距离或感受；多个独立运动不能无依据合并。"],
            durationMinutes: ["这一次已经进行的运动总时长，统一分钟，允许小数。", "用户明确时长或准确单位换算", "距离、次数不是分钟；未说时长不能按常识推算。"],
            intensity: ["用户对本次运动费力程度的自评。", "用户明确自述并确认对应选项", "不能仅按运动名称、心率或时长推断强度；没说就留空。"],
            recovery: ["用户在本次运动后的精神或疲劳感受。", "用户明确自述", "不是医学恢复评估，不从训练量推测疲劳。"],
            startTime: ["本次运动实际开始时分，24小时HH:mm。", "用户明确时间", "不按上传时间、当前时刻或结束时间倒推。"],
            endTime: ["同一次运动实际结束时分，24小时HH:mm。", "用户明确时间", "不把计划结束时间当成实际；缺失留空。"],
            steps: ["用户明确提供的当天总步数。", "用户数值或明确引用设备读数", "距离不自动换算步数，不伪造设备读取；未知留空，明确0保留。"],
            sedentaryMinutes: ["当天久坐总分钟数。", "用户明确提供全天时长", "不由工作类型或专注时长推测；未知null，明确0保留。"],
            restingHrBpm: ["真实设备的静息心率，整数bpm。", "用户明确抄录的静息心率读数", "运动心率不能充当静息心率；不能从脸部或生活描述推断。"],
            hrvSdnnMs: ["真实设备的HRV SDNN读数，毫秒，保留原始小数。", "用户明确说明SDNN及其设备数值", "RMSSD或未明确类型的HRV不能充当SDNN；不能推断或填参考值。"],
            wearHours: ["当天设备实际佩戴总小时数。", "用户明确提供时长，可准确换算分钟", "不能由步数/心率记录数量推算佩戴时间。"],
            notes: ["运动名称和时长以外的信息：距离、组数、次数、重量、训练细节、用户感受。", "本轮明确表达", "不把助手的鼓励或默认好心情写成用户自述。"]
        },
        food: {
            meal: ["本次食用属于哪一餐。", "用户选择或明确描述", "不按当前时刻、拍照时间或图像外观猜餐次。"],
            foods: ["这次实际食用的食物名称，可以有多种。", "用户描述或清晰可见食物", "不默认整桌食物都归用户，不虚构隐藏食材。"],
            portion: ["用户吃下的数量或比例，例如半碗、两个、约150克；例子不是限制。", "用户补充优先；视觉模式可合理推算", "区分盘中总量与吃下份量；共享餐食信息不足时只问食用比例。"],
            mealTime: ["实际吃这餐的时分，24小时HH:mm。", "用户明确时间", "不能把当前时刻或拍照时间当作进餐时间。"],
            selfAssessment: ["用户对这一餐是否均衡的个人看法。", "仅用户自评", "不得由食物、热量或图片替用户判定健康程度；没说留空。"],
            calories: ["本次食用部分的总热量，kcal，不是每100克。", "标签/用户数值，或有食物及份量依据的推算", "推算取合理精度并设置estimated；未知用null而不是0。"],
            protein: ["本次食用部分的蛋白质总克数。", "标签/用户数值或配方份量推算", "JSON数字不含g，不与碳水或热量混淆。"],
            carbs: ["本次食用部分的碳水化合物总克数。", "标签/用户数值或配方份量推算", "不是食物总重量，也不是糖含量；未知留空。"],
            fat: ["本次食用部分的脂肪总克数。", "标签/用户数值或配方份量推算", "烹饪油可作配方假设但不能伪装成已观察事实。"],
            fiber: ["本次明确记录的膳食纤维克数。", "用户明确提供数值", "本字段不从菜名或图片估算；未提供则null。"],
            waterMl: ["本次明确喝下的水量，毫升。", "用户明确提供数量，可准确换算升", "杯子可见不代表喝下；不从图片猜饮水量。"],
            caffeineMg: ["本次明确摄入的咖啡因毫克数。", "用户明确提供数值", "不能用咖啡杯数或品类猜毫克；未提供则null。"],
            notes: ["用户希望保留的口味、做法或用餐感受。", "用户明确表达", "不填免责声明、减重评价或助手的鼓励。"]
        },
        mood: {
            mood: ["用户此刻自己的感受，可用多个词表达混合情绪。", "自述优先；文字隐含情绪只能作待确认候选", "不从他人经历/否定词/反讽直接贴标签，不输出强度或心理诊断。"],
            reason: ["用户说过的与心情相关的事情。", "本人的实际叙述", "不知道原因就留空，不从心情倒推虚构事件。"],
            intensity: ["用户自己给出的情绪强度，范围以字段配置为准；越高表示越强烈而非越健康。", "用户明确评级", "不能根据文字语气推断数值，也不是情绪好坏或心理健康评分。"],
            reasonTags: ["用户明确说过的相关情境，可选择多个分类。", "用户描述的事情或主动选择", "分类不是病因推断；没有相关事情就留空。"],
            moodScore: ["0–100心情自评分，越高表示心情越好。", "用户明确自评数值", "与1–10情绪强度不同；不能从措辞、声音或图片转换评分。"],
            stressScore: ["0–100压力自评分，越高表示压力越强。", "用户明确自评数值", "不从表情、语气或事件推断，不做临床判定。"],
            fatigueScore: ["0–100疲劳自评分，越高表示疲劳越强。", "用户明确自评数值", "不从照片、睡眠长度或HRV推断。"],
            firstContactTime: ["当天首次社交的实际时分HH:mm。", "用户明确提供首次社交时间", "不使用当前时间、上传时间或日程推测。"],
            socialMinutes: ["当天实际社交总分钟数。", "用户明确提供全天时长", "专注或聊天请求时长不是全天社交时间；明确0保留。"],
            notes: ["用户自己想留给自己的话。", "用户原话", "助手安慰和励志建议不属于这个字段。"]
        },
        sleep: {
            bedtime: ["该段睡眠的入睡时分，24小时HH:mm。", "用户明确时间及上下文；记录日通常为醒来日", "日期由程序计算；多组/矛盾时核对，不猜睡眠分期。"],
            wakeTime: ["同一段睡眠的醒来时分，24小时HH:mm。", "用户明确时间及入睡语境", "23:00到07:00跨午夜，01:00到07:00同日；上午/午睡优先于夜间默认。"],
            inBedTime: ["上床时分HH:mm，与入睡不同。", "用户明确提供上床时间", "不能用入睡时间或潜伏期倒推；未提供留空。"],
            inBedDate: ["上床日期YYYY-MM-DD。", "用户明确提供日期", "不能用当前日期猜；跨夜日期由程序核对。"],
            bedDate: ["入睡日期YYYY-MM-DD。", "用户明确提供日期", "与上床日期可不同，不自行补造。"],
            wakeDate: ["醒来日期YYYY-MM-DD。", "用户明确提供日期", "与起床日期可不同，不自行补造。"],
            outOfBedTime: ["实际起床时分HH:mm，与醒来不同。", "用户明确提供起床时间", "不能由醒来时间默认相同；未提供留空。"],
            outOfBedDate: ["起床日期YYYY-MM-DD。", "用户明确提供日期", "不把记录上传日期当作起床日期。"],
            sleepLatencyMinutes: ["入睡前清醒时长，分钟。", "用户明确提供时长", "不根据图片或其他时刻自动推断，未知null。"],
            wasoMinutes: ["入睡后到醒来之间夜醒总分钟数。", "用户明确提供时长", "醒来次数不是分钟数；不能从睡眠照片或感受推断。"],
            napMinutes: ["当天午睡总分钟数。", "用户明确提供全天时长", "不由疲劳感推断，明确没有午睡可保留0。"],
            quality: ["用户醒来的精神、困倦或身体感受，自由描述。", "用户自述", "不能由睡了多久推断睡得好，也不把‘累’改成精神好。"],
            notes: ["中途醒来、梦、午睡等用户补充。", "用户明确表达", "不补造睡眠问题、病因或健康结论。"]
        },
        face: {
            feeling: ["用户自己报告的今天感受。", "仅用户文字描述", "绝不能从脸部照片推断真实疲劳、情绪或精神状态。"],
            eyeArea: ["眼周可见阴影、浮肿等外观观察。", "用户观察或清晰图片", "不推断年龄、身份、疾病、颜值或实际疲惫；光照妨碍时留空核对。"],
            skinAppearance: ["可见泛红、纹理、肤色外观等，不是医学检查。", "用户观察或清晰图片", "不同光照/角度不能直接当成皮肤改善恶化，不诊断或打分。"],
            captureMode: ["用户说明本次面部记录是素颜还是带妆。", "仅用户明确说明或选择", "不得凭照片推断是否化妆；没有说明就留空。"],
            notes: ["用户愿意保留的其他描述。", "用户明确表达", "不替用户写感受，不从照片推断隐藏属性。"]
        },
        focus: {
            task: ["这一次想专注做的具体任务。", "用户表达", "不将长周期目标当已完成任务，不添加用户没说的子任务。"],
            durationMinutes: ["普通新增为预计分钟；补记/编辑已完成记录为实际分钟；由operation区分。", "用户明确时长；估时只能通过用户主动点击的估时任务", "整理阶段不自动估时，不把计划当完成，不改计时器测得的已完成时长。"],
            dayActivityStartTime: ["当天首次开始活动或工作的实际时分HH:mm。", "用户明确提供时间", "不是本次专注开始时间，不使用当前时刻或计划推断。"],
            screenMinutes: ["当天屏幕使用总分钟数。", "用户明确提供全天时长", "本次专注时长不等于全天屏幕时长；明确0保留。"],
            notes: ["这一段专注希望达到的具体边界或用户补充。", "用户描述", "不是泛泛鼓励，不擅自把任务标为完成。"]
        }
    });
    const QUESTIONS = Object.freeze({
        activity:["这次做了什么呀？","What did you do?"], durationMinutes:["这次用了多少分钟呀？","How many minutes was it?"],
        notes:["还有什么想记下呀？","Anything else to note?"], meal:["这是哪一餐呀？","Which meal was this?"],
        foods:["这次吃了些什么呀？","What did you eat?"], portion:["这一份你吃了多少呀？","How much did you eat?"],
        mood:["现在感觉怎么样呀？","How do you feel now?"], reason:["发生什么事了呀？","What happened?"],
        bedtime:["几点开始睡的呀？","When did you fall asleep?"], wakeTime:["几点醒过来的呀？","When did you wake up?"],
        quality:["醒来感觉怎么样呀？","How did waking feel?"], feeling:["今天感觉怎么样呀？","How do you feel today?"],
        eyeArea:["眼周有什么变化呀？","What did you notice near your eyes?"], skinAppearance:["皮肤有什么变化呀？","What did you notice on your skin?"],
        task:["这次想专心做什么呀？","What will you focus on?"], calories:["这份热量你知道吗？","Do you know its calories?"],
        protein:["蛋白质有多少克呀？","How much protein was there?"], carbs:["碳水有多少克呀？","How many grams of carbs?"], fat:["脂肪有多少克呀？","How many grams of fat?"]
    });
    /** 输入：id（类别）。输出：包含字段说明的序列。功能：界面类型/范围与AI说明使用同一字段配置，不维护冲突的第二套schema。 */
    function fields(id) {
        return C.category(id).fields.map(f => {
            const guide = GUIDE[id]?.[f.key];
            if (!guide) throw Error(`Missing field guide: ${id}.${f.key}`);
            return { key:f.key, label:f.label, type:f.type || "text", unit:f.unit || "", options:f.options,
                maxLength:f.max, minimum:f.minValue, maximum:f.maxValue, required:Boolean(f.required),
                meaning:guide[0], source:guide[1], exclude:guide[2], optionalSupplement:Boolean(f.group && f.group !== "nutrition"), missing:f.type === "decimal" ? null : "" };
        });
    }
    /** 输入：id、mode（new/edit/retrospective）。输出：结构化整理的附加系统规则。功能：限制为本轮补丁，保留用户原值并提供单项追问方向。 */
    function instructions(id, mode = "new") {
        return `\n逐字段填写说明（例子仅解释含义，不枚举所有允许值）：${fields(id).map(f => `${f.key}（${f.label}，${f.type}${f.unit ? "，单位"+f.unit : ""}${f.options ? "，选项"+f.options.join("/") : ""}${f.maxLength ? "，最多"+f.maxLength+"字" : ""}${f.minimum != null ? "，最小"+f.minimum : ""}${f.maximum != null ? "，最大"+f.maximum : ""}）：${f.meaning} 来源：${f.source} 边界：${f.exclude}`).join("\n")}\n` +
            `这是${mode === "edit" ? "修改已选中记录" : mode === "retrospective" ? "补记实际经历" : "新增记录草稿"}。current仅是参考，fields只返回本轮新说出/修正的字段，不照抄current，不用空值擦除旧内容。必填不是命令你编造；缺失可省略或留空，保留有依据的部分。助手鼓励不写入用户备注。` +
            `lastQuestion是用户实际看到的上一个字段问题；简短回答例如“半小时”“我只吃了一半”要结合它和current理解。用户改话题、说不想回答或在抱怨时不能机械塞进上一个空。只问一个最必要问题，不追问用户跳过的可选项。` +
            `可选返回clarification:{field:"当前字段key",kind:"missing|ambiguous"}，程序将用短句询问；不要返回长篇提问或技术说明。用户明确要清空时，可返回clearFields:[字段key]，其他空字段不表示清空。` +
            `可选返回intent:{operation:"keep|ask|add|edit",targetIndex:null}。明确入口操作优先；描述冲突、多次事件或对象不明用ask，不保存、不删除、不合并任何记录。candidates只用于指出需用户确认的对象。`;
    }
    /** 输入：id、options（表单/问题快照）。输出：最小白名单上下文。功能：不发送其他类别字段、Key、原图或历史聊天。 */
    function context(id, options = {}) {
        const current = {}, definitions = fields(id);
        for (const f of definitions) {
            const v = options.current?.[f.key];
            if (["string","number"].includes(typeof v)) current[f.key] = String(v).slice(0, f.maxLength || 100);
        }
        const q = options.lastQuestion;
        return { operation:options.operation || "new", current,
            missing:definitions.filter(f => !f.optionalSupplement && !String(current[f.key] ?? "").trim()).map(f => f.key),
            lastQuestion:q && definitions.some(f => f.key === q.field) ? {field:q.field, question:String(q.question || "").slice(0,80)} : null,
            candidates:(options.candidates || []).slice(0,12).map((r,index) => ({index, data:Object.fromEntries(definitions.filter(f => r.data?.[f.key] != null).map(f => [f.key,String(r.data[f.key]).slice(0,100)]))})) };
    }
    /** 输入：id、原文。输出：明确要求清空的字段keys。功能：模型空值不能删除原内容，清空还需原文包含具体字段或全称。 */
    function explicitClears(id, text) {
        const value = String(text || "");
        if (!/清空|删掉|删除|去掉|\b(clear|remove|delete)\b/i.test(value) || /不要|别|不用|do not|don['’]t/i.test(value)) return [];
        const aliases = {notes:/备注|补充|留给自己|\bnotes?\b/i, reason:/原因|发生了什么|\breason\b/i,
            quality:/醒来.{0,4}感受|\bquality\b/i, portion:/份量|分量|\bportion\b/i,
            moodScore:/心情评分|心情分数|mood score/i,stressScore:/压力|stress/i,fatigueScore:/疲劳|fatigue/i,
            fiber:/纤维|fiber/i,waterMl:/饮水|喝水|water/i,caffeineMg:/咖啡因|caffeine/i,
            socialMinutes:/社交总时长|social time/i,screenMinutes:/屏幕时长|屏幕总时长|screen time/i,
            sedentaryMinutes:/久坐|sedentary/i,restingHrBpm:/静息心率|resting heart rate|resting hr/i,
            hrvSdnnMs:/SDNN/i,wearHours:/佩戴时长|wear time/i,sleepLatencyMinutes:/入睡前清醒|入睡潜伏期|sleep latency/i,
            wasoMinutes:/夜醒|waso/i,napMinutes:/午睡|nap/i};
        const commands=value.split(/[，,;；。\n]|然后|并且|\band\b|\bthen\b/i).filter(clause=>/清空|删掉|删除|去掉|\b(clear|remove|delete)\b/i.test(clause));
        return fields(id).filter(f => commands.some(clause=>clause.includes(f.label.split(" · ")[0]) || clause.includes(f.key) || aliases[f.key]?.test(clause))).map(f => f.key);
    }
    /** 输入：口述数字。输出：有限数字或NaN。功能：只做明确单位换算，不从运动/任务类型猜时长。 */
    function spokenNumber(value) {
        const text = String(value || "").trim();
        if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
        return S.spokenNumber(text);
    }
    /** 输入：原话。输出：明确说出的分钟数或null。功能：小时准确换算为分钟，未说单位时绝不补数。 */
    function durationMinutes(text) {
        const match = /([零〇一二两三四五六七八九十百\d]+(?:\.\d+)?)\s*(个?小时|钟头|hours?|hrs?|h|分(?:钟)?|mins?|minutes?)/i.exec(String(text || ""));
        if (!match) return null;
        const amount = spokenNumber(match[1]);
        if (!Number.isFinite(amount) || amount <= 0) return null;
        const minutes = /小时|钟头|hours?|hrs?|^h$/i.test(match[2]) ? amount * 60 : amount;
        return Math.round(minutes * 100) / 100;
    }
    /** 输入：候选文字及长度。输出：清理后的短字段。功能：去掉口头起句和尾部标点，不改写用户事实。 */
    function phrase(value, max = 60) {
        return String(value || "").replace(/^[\s，。；、,:：]+|[\s，。；、,:：]+$/g, "").replace(/^(?:我(?:今天|刚才|现在)?|今天|刚才)\s*/u, "").trim().slice(0, max);
    }
    /** 输入：原话、起始锚点、结束锚点。输出：锚点后的原话片段。功能：只提取用户明确分段，不做同义改写。 */
    function after(text, start, stop = /[。；]/) {
        const match = start.exec(String(text || ""));
        if (!match) return "";
        const tail = String(text).slice(match.index + match[0].length), end = tail.search(stop);
        return phrase(end < 0 ? tail : tail.slice(0, end));
    }
    /** 输入：原话。输出：明确的运动名称。功能：高频名称用于即时反馈；开放词汇仍由模型整理。 */
    function sportActivity(text) {
        const match = /(跑步|慢跑|散步|走路|健走|游泳|骑车|骑行|瑜伽|跳绳|深蹲|力量训练|健身|爬山|篮球|足球|羽毛球|网球|普拉提|舞蹈|太极|划船|椭圆机)/.exec(String(text || ""));
        return match?.[1] || "";
    }
    function explicitSleepClock(text, key) {
        try { const value=JSON.parse(text)?.[key]; if (typeof value==='string' && /^\d{2}:\d{2}$/.test(value)) return S.clock(value); } catch { /* Ordinary utterance. */ }
        const role=key==='bedtime'?'入睡|睡着|fell asleep|sleep onset':'醒来|醒了|woke up|waking';
        const periods='下午|傍晚|晚上|晚间|夜里|夜间|昨晚|昨夜|今晚|前晚|凌晨|清晨|早上|上午|今早|今晨|半夜|中午';
        const time=`(?:(${periods})\\s*)?([零〇一二两三四五六七八九十\\d]{1,3})(?::([0-9]{1,2})|[点时](?!间|长)(?:(半|一刻|二刻|三刻)|([零〇一二两三四五六七八九十\\d]{1,3})分?)?)`;
        const input=String(text||'').replace(/：/g,':');
        const match=new RegExp(`(?:${role})\\s*(?:是|在|为|at)?\\s*${time}`,'i').exec(input)
            || new RegExp(`${time}\\s*(?:才|就|时)?(?:${role})`,'i').exec(input);
        if (!match) return '';
        const prefix=input.slice(0,match.index).split(/[。;；\n]/).at(-1)||'';
        const period=match[1]||[...prefix.matchAll(new RegExp(periods,'g'))].at(-1)?.[0]||'';
        let hour=S.spokenNumber(match[2]);
        const minute=match[3]?Number(match[3]):match[5]?S.spokenNumber(match[5]):({半:30,一刻:15,二刻:30,三刻:45}[match[4]]||0);
        if (/晚上|晚间|夜里|夜间|昨晚|昨夜|今晚|前晚/.test(period)) { if(hour===12)hour=0;else if(hour>=6&&hour<12)hour+=12; }
        else if (/下午|傍晚/.test(period)&&hour<12)hour+=12;
        else if (/凌晨|清晨|早上|上午|今早|今晨|半夜/.test(period)&&hour===12)hour=0;
        else if (period==='中午'&&hour<4)hour+=12;
        return S.clock(`${hour}:${String(minute).padStart(2,'0')}`);
    }
    // 上床/起床并非睡着/醒来；出现明确新角色时不再按任意两组时刻猜测睡眠区间。
    function sleepSpeech(text, options = {}) {
        if (!/上床|起床|inBed(?:Time|Date)|outOfBed(?:Time|Date)|(?:went to|in|out of) bed|got up/i.test(String(text||'')))
            return S.fromSpeech(text, options);
        const fields={};
        for (const key of ['bedtime','wakeTime']) {
            const exact=explicitSleepClock(text,key);
            if (exact) fields[key]=exact;
        }
        return {fields, dates:{}, warnings:[], explicitRoles:true};
    }
    /** 输入：id、原文、options。输出：可以先展示的高置信草稿及日期。功能：六类口述先即时回填明确事实，模型随后补全歧义。 */
    function early(id, text, options = {}) {
        const input = String(text || "").trim(), fields = {};
        if (!input) return {fields, dates:{}};
        if (id === "sleep") {
            const p = sleepSpeech(text, {recordDate:options.recordDate});
            if (p.explicitRoles || (!p.warnings.length && p.fields.bedtime && p.fields.wakeTime && (!p.dates?.wakeDate || p.dates.wakeDate === options.recordDate)))
                Object.assign(fields, p.fields);
            const quality = /醒来(?:后|以后)?[，,\s]*(?:我)?(?:觉得|感觉)\s*([^，。；]{1,60})/.exec(input)?.[1];
            if (quality) fields.quality = phrase(quality, 60);
            const notes = /(中途[^。；]{1,28}|做梦[^。；]{1,28}|午睡[^。；]{1,28})/.exec(input)?.[1];
            if (notes) fields.notes = phrase(notes, 32);
            return {fields, dates:p.dates || {}};
        }
        if (id === "sport") {
            const activity = sportActivity(input), minutes = durationMinutes(input.split(/[，,;；。]/).filter(clause=>!/久坐|佩戴|sedentary|wear(?: time| hours)/i.test(clause)).join('，'));
            if (activity) fields.activity = activity;
            if (minutes != null) fields.durationMinutes = minutes;
            const detail = /(\d+(?:\.\d+)?\s*(?:公里|千米|km|米|m|组|次|个)(?:[^。；]{0,28})?)/i.exec(input)?.[1];
            if (detail) fields.notes = phrase(detail, 60);
        }
        else if (id === "focus") {
            const minutes = durationMinutes(input.split(/[，,;；。]/).filter(clause=>!/屏幕|screen(?: time)/i.test(clause)).join('，'));
            if (minutes != null) fields.durationMinutes = minutes;
            const taskMatch = /(?:我)?(?:想|准备|打算|要)(?:专注|集中精力)?\s*([^，。；]{1,60}?)(?=\s*[零〇一二两三四五六七八九十百\d]+(?:\.\d+)?\s*(?:个?小时|钟头|h|分钟|分|mins?|minutes?)|[，。；]|$)/i.exec(input);
            if (taskMatch) fields.task = phrase(taskMatch[1].replace(/^(?:做|完成)/, ""), 60);
            const notes = after(input, /(?:希望|目标是|做到)\s*/, /[。；]/);
            if (notes) fields.notes = phrase(notes, 60);
        }
        else if (id === "food") {
            const meal = ["早餐","午餐","晚餐","加餐"].find(value => input.includes(value));
            if (meal) fields.meal = meal;
            const foods = /(?:吃了|吃的是|喝了|喝的是)\s*([^。；]{1,60})/.exec(input)?.[1];
            if (foods) fields.foods = phrase(foods.split(/，(?:大概|份量|分量|一共)/)[0], 60);
            const portion = /(?:大概|份量|分量|吃了)\s*((?:半|一|二|两|三|四|五|六|七|八|九|十|\d)+(?:碗|盘|份|个|片|块|克|g|毫升|ml)[^，。；]{0,20})/i.exec(input)?.[1];
            if (portion) fields.portion = phrase(portion, 50);
        }
        else if (id === "mood") {
            const explicit = /(?:我)?(?:现在|今天)?(?:觉得|感觉|心情是|心情)\s*([^，。；]{1,60}?)(?=\s*(?:，?因为|，?原因是)|[。；]|$)/.exec(input)?.[1];
            const named = /(不开心|开心|高兴|平静|放松|轻松|难过|失落|生气|烦躁|焦虑|紧张|疲惫|释然|委屈|孤独|兴奋|满足)/.exec(input)?.[1];
            if (explicit || named) fields.mood = phrase(explicit || named, 60);
            const reason = after(input, /(?:因为|原因是)\s*/, /[。；]/);
            if (reason) fields.reason = phrase(reason, 60);
            const notes = after(input, /(?:想对自己说|留给自己)\s*/, /[。；]/);
            if (notes) fields.notes = phrase(notes, 32);
        }
        else if (id === "face") {
            const feeling = /(?:我)?(?:今天|现在)?(?:自己)?(?:觉得|感觉)\s*([^，。；]{1,40})/.exec(input)?.[1];
            const eye = /眼周(?:看起来|是)?\s*([^，。；]{1,50})/.exec(input)?.[1];
            const skin = /皮肤(?:看起来|是)?\s*([^，。；]{1,60})/.exec(input)?.[1];
            if (feeling) fields.feeling = phrase(feeling, 40);
            if (eye) fields.eyeArea = phrase(eye, 50);
            if (skin) fields.skinAppearance = phrase(skin, 60);
        }
        return {fields, dates:{}};
    }
    /** 输入：id、模型建议、合并草稿、语言和操作类型。输出：可信的单字段追问或null。功能：只允许已知字段，缺项只追问必填项，内容由本地模板生成。 */
    function question(id, suggestion, current = {}, language = "zh", operation = "new") {
        const defs = fields(id), selected = defs.find(f => f.key === suggestion?.field);
        let f = selected && (suggestion.kind === "ambiguous" || selected.required && !String(current[selected.key] ?? "").trim()) ? selected : null;
        if (!f) f = defs.find(x => x.required && !String(current[x.key] ?? "").trim());
        const timeQuestion = ["edit","retrospective"].includes(operation) ? ["这次专注了多久呀？","How long did you focus?"] : ["这次想专注多久呀？","How long would you like to focus?"];
        const text = f && (id === "focus" && f.key === "durationMinutes" ? timeQuestion : QUESTIONS[f.key])?.[language === "en" ? 1 : 0];
        return text ? {field:f.key, question:text} : null;
    }
    return {GUIDE, fields, instructions, context, explicitClears, explicitSleepClock, sleepSpeech, early, question};
})();
