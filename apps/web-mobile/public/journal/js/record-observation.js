/* Observation time is separate from the server's receipt and revision times. */
__fluffyModules["record-observation.js"] = (() => {
    "use strict";
    const Sleep = __fluffyModules["sleep-time.js"], Catalog = __fluffyModules["catalog.js"], L = __fluffyModules["entry-i18n.js"];
    const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    function localInput(value, zone = timeZone()) {
        if (!value || !Number.isFinite(Date.parse(value))) return "";
        const date = new Date(value);
        const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23" }).formatToParts(date).map(part => [part.type, part.value]));
        return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
    }
    function parseInput(value, zone = timeZone()) {
        if (!value) return null;
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Sleep.validDate(value.slice(0, 10)) || !Sleep.clock(value.slice(11))) throw Error("日期时间无效，请重新选择。");
        return Sleep.localMoment(value.slice(0, 10), value.slice(11), zone).toISOString();
    }
    function hasDaily(category, data) {
        return Catalog.category(category).fields.some(field => field.daily && data[field.key] != null && String(data[field.key]).trim() !== "");
    }
    function prepare({ category, data, recordDate, observation = null, existing = false, estimated = false }, now = new Date()) {
        const result = observation ? { ...observation } : {
            observedAt: null, periodStartAt: null, periodEndAt: null, timeZone: timeZone(),
            timeStepMin: 5, coverage: "event", provenance: estimated ? "estimated" : "manual"
        };
        const iso = (day, clock) => Sleep.localMoment(day, clock, result.timeZone).toISOString();
        // Unknown historical moments stay unknown. The current confirmation is
        // a valid observation moment, but is never backdated to a historical day.
        if (category !== "sleep" && !existing && !observation && recordDate === Sleep.dateKey(now)) result.observedAt = now.toISOString();
        let sleepStart = null, sleepEnd = null;
        if (category === "sleep" && data.startedAt && data.endedAt) {
            const preservePrecision = (oldValue, nextValue) => oldValue && localInput(oldValue, result.timeZone) === localInput(nextValue, result.timeZone) ? oldValue : nextValue;
            sleepStart = preservePrecision(result.periodStartAt, data.inBedTime && data.inBedDate ? iso(data.inBedDate, data.inBedTime) : data.startedAt);
            sleepEnd = preservePrecision(result.periodEndAt, data.outOfBedTime && data.outOfBedDate ? iso(data.outOfBedDate, data.outOfBedTime) : data.endedAt);
            if (result.coverage !== "day") { result.coverage = "interval"; result.periodStartAt = sleepStart; result.periodEndAt = sleepEnd; }
            if (!existing && !result.observedAt) result.observedAt = sleepEnd;
        }
        if (hasDaily(category, data) || result.coverage === "day") {
            result.coverage = "day";
            result.periodStartAt = iso(recordDate, "00:00");
            result.periodEndAt = iso(Sleep.addDays(recordDate, 1), "00:00");
            if (sleepStart && Date.parse(sleepStart) < Date.parse(result.periodStartAt)) result.periodStartAt = sleepStart;
            if (sleepEnd && Date.parse(sleepEnd) > Date.parse(result.periodEndAt)) result.periodEndAt = sleepEnd;
        }
        if (result.provenance === "device" || result.provenance === "imported" || result.provenance === "clinical_record") result.timeStepMin = null;
        if (result.periodStartAt && result.periodEndAt && Date.parse(result.periodStartAt) > Date.parse(result.periodEndAt)) throw Error("覆盖结束时间不能早于开始时间。");
        // A known observation belongs inside its availability interval. Unknown
        // historical events keep null bounds instead of receiving today's time.
        if (result.observedAt) {
            if (!result.periodStartAt || Date.parse(result.observedAt) < Date.parse(result.periodStartAt)) result.periodStartAt = result.observedAt;
            if (!result.periodEndAt || Date.parse(result.observedAt) > Date.parse(result.periodEndAt)) result.periodEndAt = result.observedAt;
        }
        return result;
    }
    function completeFocus({ data, recordDate, observation, focus }) {
        const result = prepare({ category: "focus", data, recordDate, observation, existing: true });
        const start = Number.isFinite(Date.parse(focus?.startedAt)) ? focus.startedAt : null;
        const end = Number.isFinite(Date.parse(focus?.endedAt)) ? focus.endedAt : null;
        result.observedAt = end;
        result.timeStepMin = null;
        if (result.coverage === "day") {
            if (start && Date.parse(start) < Date.parse(result.periodStartAt)) result.periodStartAt = start;
            if (end && Date.parse(end) > Date.parse(result.periodEndAt)) result.periodEndAt = end;
        } else {
            result.coverage = start && end ? "interval" : "event";
            result.periodStartAt = start;
            result.periodEndAt = end;
        }
        return result;
    }
    const node = (tag, text = "") => { const element = document.createElement(tag); element.textContent = text; return element; };
    class ObservationForm {
        constructor(value, onChange = () => {}, onStep = () => {}) {
            this.original = value ? structuredClone(value) : null;
            this.timeZone = value?.timeZone || timeZone();
            this.dirty = false;
            this.inputs = {};
            this.labels = [];
            const labelText = (element, zh, en, attribute = null) => { this.labels.push({ element, zh, en, attribute }); return element; };
            this.element = node("details");
            this.element.className = "record-extra observation-fields";
            const summary = node("summary", L.t("时间与来源", "Time and source"));
            labelText(summary, "时间与来源", "Time and source");
            summary.dataset.extraTitle = "observation";
            this.element.append(summary);
            const body = node("div"); body.className = "record-extra-body"; this.element.append(body);
            const description = node("p", L.t("补记请填写真实发生时间，保存时间会自动记录。", "For a past entry, use the actual event time. Save time is recorded separately."));
            labelText(description, "补记请填写真实发生时间，保存时间会自动记录。", "For a past entry, use the actual event time. Save time is recorded separately.");
            description.className = "record-field-hint";
            body.append(description);
            const field = (key, zh, en, type = "datetime-local", choices = null) => {
                const wrap = node("label"); wrap.className = "field";
                const title = node("span", L.t(zh, en)); title.className = "field-header";
                labelText(title, zh, en);
                const input = node(choices ? "select" : "input"); input.id = `observation-${key}`;
                input.setAttribute("aria-label", L.t(zh, en));
                labelText(input, zh, en, "aria-label");
                if (choices) for (const [value, labelZh, labelEn] of choices) { const option = node("option", L.t(labelZh, labelEn)); labelText(option, labelZh, labelEn); option.value = value; input.append(option); }
                else { input.type = type; input.step = "60"; }
                wrap.append(title, input); body.append(wrap); this.inputs[key] = input;
                input.addEventListener("change", () => { this.dirty = true; this.inputs.timeStepMin.disabled = ["device", "imported"].includes(this.inputs.provenance.value); onStep(this.step()); onChange(); });
                return input;
            };
            for (const [key, zh, en] of [["observedAt", "实际观察时间", "Observation time"], ["periodStartAt", "覆盖开始时间", "Period start"], ["periodEndAt", "覆盖结束时间", "Period end"]]) field(key, zh, en).value = localInput(value?.[key], this.timeZone);
            field("coverage", "记录范围", "Coverage", "", [["event", "这一刻", "This moment"], ["interval", "一段时间", "An interval"], ["day", "全天总计", "Full-day total"]]).value = value?.coverage || "event";
            field("provenance", "数值来源", "Value source", "", [["manual", "自己填写", "Self-reported"], ["estimated", "近似估计", "Estimated"], ["device", "抄录设备读数", "Transcribed device reading"], ["imported", "抄录已有记录", "Transcribed existing record"]]).value = value?.provenance === "clinical_record" ? "imported" : value?.provenance || "manual";
            field("timeStepMin", "手动时间步长", "Manual time step", "", [[5, "5 分钟", "5 min"], [10, "10 分钟", "10 min"], [15, "15 分钟", "15 min"], [30, "30 分钟", "30 min"]]).value = [5, 10, 15, 30].includes(value?.timeStepMin) ? value.timeStepMin : 5;
            const zone = node("p", `${L.t("记录时区", "Entry time zone")} · ${this.timeZone}`); zone.className = "record-field-hint"; body.append(zone);
            labelText(zone, `记录时区 · ${this.timeZone}`, `Entry time zone · ${this.timeZone}`);
            this.dailyHint = node("p", L.t("全天项按记录日期的完整一天保存；今天尚未结束时，可晚些再补齐。", "Full-day values cover the selected calendar day. You can finish today's totals later."));
            this.dailyHint.className = "record-field-hint daily-coverage-hint"; body.append(this.dailyHint);
            labelText(this.dailyHint, "全天项按记录日期的完整一天保存；今天尚未结束时，可晚些再补齐。", "Full-day values cover the selected calendar day. You can finish today's totals later.");
            this.inputs.timeStepMin.disabled = ["device", "imported"].includes(this.inputs.provenance.value);
            onStep(this.step());
        }
        step() { return ["device", "imported"].includes(this.inputs.provenance.value) ? 1 : Number(this.inputs.timeStepMin.value) || 5; }
        syncDaily(daily, recordDate) {
            if (daily && !this.forcedDay) this.previousCoverage = this.inputs.coverage.value;
            if (daily) this.inputs.coverage.value = "day";
            else if (this.forcedDay) this.inputs.coverage.value = this.previousCoverage || "event";
            this.forcedDay = daily;
            this.inputs.coverage.disabled = daily;
            const wholeDay = daily || this.inputs.coverage.value === "day";
            this.dailyHint.hidden = !wholeDay;
            for (const key of ["periodStartAt", "periodEndAt"]) {
                const input = this.inputs[key];
                if (wholeDay && !input.disabled) input.dataset.beforeDay = input.value;
                if (wholeDay) input.value = `${key === "periodStartAt" ? recordDate : Sleep.addDays(recordDate, 1)}T00:00`;
                else if (input.disabled) input.value = input.dataset.beforeDay || "";
                input.disabled = wholeDay;
            }
        }
        localize() { for (const { element, zh, en, attribute } of this.labels) { if (attribute) element.setAttribute(attribute, L.t(zh, en)); else element.textContent = L.t(zh, en); } }
        value() {
            if (!this.dirty) return this.original ? structuredClone(this.original) : null;
            const timestamp = key => this.original?.[key] && this.inputs[key].value === localInput(this.original[key], this.timeZone) ? this.original[key] : parseInput(this.inputs[key].value, this.timeZone);
            return {
                observedAt: timestamp("observedAt"), periodStartAt: timestamp("periodStartAt"), periodEndAt: timestamp("periodEndAt"),
                timeZone: this.timeZone, timeStepMin: this.step(), coverage: this.inputs.coverage.value, provenance: this.inputs.provenance.value
            };
        }
    }
    return { prepare, completeFocus, hasDaily, parseInput, localInput, ObservationForm };
})();
