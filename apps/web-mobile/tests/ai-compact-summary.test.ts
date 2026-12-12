import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validCompactReportBullet } from "../src/services/reportSummaryContract.ts";
import {
  conversationArchiveId,
  conversationNeedsDailyRollover,
  fallbackConversationTitle,
  normalizeGeneratedConversationTitle,
} from "../src/services/aiConversationSessions.ts";

const healthFunction = readFileSync(new URL("../../../backend/supabase/functions/ai-health-report/index.ts", import.meta.url), "utf8");
const dietFunction = readFileSync(new URL("../../../backend/supabase/functions/ai-diet-report/index.ts", import.meta.url), "utf8");
const recordsScreen = readFileSync(new URL("../src/features/records/RecordsScreen.tsx", import.meta.url), "utf8");
const reportExplorer = readFileSync(new URL("../src/components/HealthReportExplorer.tsx", import.meta.url), "utf8");
const dashboard = readFileSync(new URL("../src/features/records/RecordModuleDashboard.tsx", import.meta.url), "utf8");
const healthService = readFileSync(new URL("../src/services/healthReport.ts", import.meta.url), "utf8");
const dietService = readFileSync(new URL("../src/services/dietReport.ts", import.meta.url), "utf8");
const aiService = readFileSync(new URL("../src/services/ai.ts", import.meta.url), "utf8");
const mediaService = readFileSync(new URL("../src/services/media.ts", import.meta.url), "utf8");
const aiScreen = readFileSync(new URL("../src/features/chat/AIScreen.tsx", import.meta.url), "utf8");
const userCloudState = readFileSync(new URL("../src/services/userCloudState.ts", import.meta.url), "utf8");

test("Chinese compact AI summaries accept exactly seven Han characters only", () => {
  assert.equal(validCompactReportBullet("近周节律较平稳", "zh"), true);
  assert.equal(validCompactReportBullet("近周节律平稳", "zh"), false);
  assert.equal(validCompactReportBullet("近周节律保持平稳", "zh"), false);
  assert.equal(validCompactReportBullet("近周节律较平稳。", "zh"), false);
  assert.equal(validCompactReportBullet("近周节律较平一", "zh"), true);
});

test("Chinese weekly insight points accept exactly fourteen Han characters without punctuation", () => {
  assert.equal(validCompactReportBullet("本周整体节律呈现平稳上行趋势", "zh", true), true);
  for (const fragment of [
    "本周节律评分缓慢上行且记录较",
    "睡眠中点与起床时刻仅有小幅移",
    "从周初到周末节律评分呈小幅上",
    "营养与专注呈反向共同变化但不",
    "下周每天起床后立刻记下时刻连",
  ]) assert.equal(validCompactReportBullet(fragment, "zh", true), false);
  assert.equal(validCompactReportBullet("本周整体节律呈现平稳上行趋", "zh", true), false);
  assert.equal(validCompactReportBullet("本周整体节律呈现平稳上行趋势。", "zh", true), false);
});

test("image conversations retain typed health extraction instead of forcing unknown", () => {
  assert.doesNotMatch(aiService, /input\.imageAnalysis \|\| !shouldExtractHealthData/);
  assert.match(aiScreen, /candidate \? \{ preExtracted: \{ dataType: "nutrition"/);
  assert.doesNotMatch(aiScreen, /dataType: candidate \? "nutrition" : "unknown"/);
  assert.match(aiScreen, /const recognizedEntry = candidate \?\? \(typedMessage/);
});

test("diet report prompt repeats per-item length gates and uses accurately counted conditional examples", () => {
  assert.match(dietFunction, /逐条字数硬性门槛/);
  assert.match(dietFunction, /14 字或 19 字都不合格/);
  assert.match(dietFunction, /6 字或 8 字都不合格/);
  assert.match(dietFunction, /再次强调：四条正文逐条满足 15–18 个汉字/);
  assert.match(dietFunction, /撰写时优先写成 16–17 个汉字/);
  assert.match(dietFunction, /上一稿未通过逐项字数与格式校验/);
  assert.match(dietFunction, /14 字正文不能原样保留/);
  assert.match(dietFunction, /示例仅说明长度，不能代替数据分析/);
  for (const [example, expectedCount] of [
    ["近七日有记录的能量摄入整体较为平稳", 17],
    ["近周能量较平稳", 7],
    ["目前仅有少量饮食记录趋势仍需更多观察", 18],
    ["饮食记录尚不足", 7],
  ] as const) {
    assert.ok(dietFunction.includes(example));
    assert.equal(example.match(/\p{Script=Han}/gu)?.length, expectedCount);
  }
});

test("weekly AI compact points are generated as complete lines rather than display-time slices", () => {
  assert.match(healthFunction, /compactBullets/);
  assert.match(healthFunction, /targetLength = weekly \? 14 : 7/);
  assert.match(healthFunction, /fallbackHan/);
  assert.match(healthFunction, /compactBullets must contain five items/);
  assert.match(healthFunction, /五条均为十四个汉字/);
  assert.match(healthFunction, /禁止先写长句再截断/);
  assert.match(healthFunction, /if \(weekly\) return ""/);
  assert.match(healthFunction, /语义完整的十四个汉字/);
  for (const example of [
    "本周节律评分呈现缓慢上升趋势",
    "睡眠中点与起床时刻仅小幅波动",
    "本周六类健康记录覆盖比较完整",
    "营养专注变化方向存在明显差异",
    "下周每天起床后及时记录满七天",
  ]) {
    assert.ok(healthFunction.includes(example));
    assert.equal(example.match(/\p{Script=Han}/gu)?.length, 14);
  }
  assert.match(dietFunction, /compactBullets/);
  assert.doesNotMatch(dietFunction, /fallbackHan|slice\(0, 7\)/);
  assert.match(dietFunction, /diet-summary\.ts/);
  assert.match(healthFunction, /不能只是截断 headline/);
  assert.match(dietFunction, /不能仅截断 B 项/);
  assert.match(healthFunction, /bullets: \{ \.\.\.report, sourceFingerprint: fingerprint \}/);
  assert.match(dietFunction, /ai_feedback: JSON\.stringify\(stored\)/);
  assert.match(dietFunction, /max_tokens: 500/);
  assert.match(dietFunction, /previousDraft\.slice\(0, 3000\)/);
  assert.match(dietFunction, /attempt < 3/);
  assert.match(dietFunction, /acceptedBullets\.every\(Boolean\) && acceptedCompactBullets\.every\(Boolean\)/);
  assert.match(dietFunction, /acceptedBullets\[index\] \|\| rawBullets\[index\]/);
  assert.match(dietFunction, /非空项已经被系统锁定/);
  assert.match(dietFunction, /repairSingleBullet\(\{/);
  assert.match(dietFunction, /目标恰好 16 个汉字，验收范围 15–18 个汉字/);
  assert.match(dietFunction, /repairsRemaining = 2/);
  assert.match(dietFunction, /bullets\[\$\{index\}\] has \$\{count\}/);
});

test("all module overview failures surface the server message and remain retryable", () => {
  assert.match(healthService, /context\.clone\(\)\.json\(\)/);
  assert.match(dietService, /context\.clone\(\)\.json\(\)/);
  assert.match(healthService, /headers: \{ Authorization: `Bearer \$\{currentSession\.access_token\}` \}/);
  assert.match(dietService, /headers: \{ Authorization: `Bearer \$\{accessToken\}` \}/);
  assert.match(dashboard, /data-ai-state=\{overviewInsightLoading \? "loading" : overviewInsight \? "ready" : overviewInsightError \? "error" : "idle"\}/);
  assert.match(dashboard, /overviewInsight \?\? overviewInsightError/);
  assert.match(dashboard, /重新生成/);
  assert.doesNotMatch(dashboard, /真实 AI 暂时不可用/);
});

test("mood overview copy, factors, and diary action follow the shared compact layout contract", () => {
  assert.match(dashboard, /"今日情绪"/);
  assert.doesNotMatch(dashboard, /"今日情绪摘要"/);
  assert.doesNotMatch(dashboard, /className="mood-summary-sync"/);
  assert.match(dashboard, /data-diary-state=\{hasDiary \? "written" : "empty"\}/);
  assert.match(dashboard, /"写下今天的情绪日志"/);
  assert.match(dashboard, /"查看 \/ 修改今天的情绪日志"/);
  assert.match(dashboard, /aria-pressed=\{selectedFactors\.includes\(factor\.value\)\}/);
});

test("report explorer uses recorded chart data while detailed reports keep normal AI bullets", () => {
  assert.match(recordsScreen, /<HealthReportExplorer[\s\S]+bundle=\{dataLoadError \? null : trendBundle\}/);
  assert.doesNotMatch(recordsScreen, /hubCompactPoints|report\.compactBullets|const recordedModules = recordModules/);
  assert.match(dashboard, /reportInsights = .*dietReport\?\.bullets/);
  assert.match(dashboard, /healthReport\?\.bullets/);
});

test("health report results stay in memory and saved data relies on the server source fingerprint", () => {
  assert.match(healthService, /sourceRevision: string; report: HealthAiReport/);
  assert.match(healthService, /const userKey = sessionData\.session\?\.user\.id \?\? "anonymous"/);
  assert.match(healthService, /if \(input\.refresh\) resolved\.delete\(baseKey\)/);
  assert.match(healthService, /cached\?\.sourceRevision === input\.sourceRevision/);
  assert.match(healthService, /resolved\.set\(baseKey, \{ sourceRevision: input\.sourceRevision, report \}\)/);
  assert.match(healthService, /healthReportSourceRevision/);
  assert.match(healthService, /healthMetrics: inPeriod\(bundle\.healthMetrics\)/);
  assert.doesNotMatch(recordsScreen, /loadHealthAiReport\([^\n]+refresh: true/);
  assert.doesNotMatch(recordsScreen, /loadDietAiReport\([^\n]+refresh: true/);
});

test("detailed report prose and auxiliary AI routes remain wired without six unused hub requests", () => {
  assert.match(healthService, /type HealthReportScope = "mood" \| "sleep" \| "exercise" \| "focus" \| "face" \| "weekly"/);
  assert.match(healthService, /functions\.invoke<HealthAiReport>\("ai-health-report"/);
  assert.match(healthService, /report\.provider !== "deepseek"/);
  assert.match(dietService, /functions\.invoke<DietAiReport>\("ai-diet-report"/);

  assert.match(dashboard, /module !== "diet"[\s\S]+loadHealthAiReport\(\{ scope: module/);
  assert.match(dashboard, /module === "diet"[\s\S]+loadDietAiReport\(\{ date: props\.recordDate/);
  assert.match(dashboard, /module-overview-ai/);
  assert.match(dashboard, /reportInsights\.map/);

  assert.doesNotMatch(recordsScreen, /recordedModules\.forEach/);
  // The requested All category replaced the removed hub summary. Keep the
  // weekly route and sparse-data gate covered without restoring obsolete UI.
  assert.doesNotMatch(recordsScreen, /hubAssociation|hubAiEligible|hubHasSignificantPattern/);
  assert.match(reportExplorer, /data-health-category="all"[\s\S]+onClick=\{onOpenWeekly\}/);
  assert.match(recordsScreen, /onOpenWeekly=\{\(\) => \{ setReportMode\("weekly"\)/);
  assert.match(recordsScreen, /weeklyContent=\{weeklyContent\}/);
  assert.match(recordsScreen, /weeklyRecordedDateCount\(trendBundle, weeklyStart, weeklyEnd\) < 5/);
  assert.match(recordsScreen, /scope: "weekly", endDate: weeklyEnd/);
  assert.match(recordsScreen, /AI 周节律洞察/);

  assert.match(aiService, /functions\.invoke\("ai-extract-data"/);
  assert.match(aiService, /functions\.invoke<Response>\("ai-chat-reply"/);
  assert.match(mediaService, /functions\.invoke<[\s\S]+>\("diet-extract"/);
  assert.match(mediaService, /functions\.invoke<FaceAnalysisResult>\("face-analyze"/);
  assert.match(dashboard, /focus-ai-priority-button[\s\S]+onOpenAi/);
  assert.match(dashboard, /focus-ai-plan-button[\s\S]+onOpenAi/);
});

test("AI conversations roll over by the device calendar day and receive stable archive identities", () => {
  const messages = [{
    id: "25ab4e21-bf1b-4ab5-8f99-5e903aac9b36",
    role: "user",
    content: "昨晚睡眠不够，今天怎样安排？",
    created_at: "2026-09-07T08:00:00.000Z",
  }];
  assert.equal(conversationNeedsDailyRollover(messages, "2026-09-08"), true);
  assert.equal(conversationNeedsDailyRollover(messages, "2026-09-07"), false);
  assert.equal(conversationArchiveId(messages), messages[0].id);
});

test("conversation archive titles use AI-sized titles with dated multi-chat fallbacks", () => {
  assert.equal(normalizeGeneratedConversationTitle("标题：改善睡眠稳定日间节律", "zh"), "改善睡眠稳定日间节律");
  assert.equal(normalizeGeneratedConversationTitle("太短", "zh"), null);
  assert.equal(fallbackConversationTitle("2026-09-08", "zh", []), "9月8日 AI 对话");
  assert.equal(fallbackConversationTitle("2026-09-08", "zh", [{ dayKey: "2026-09-08" }]), "9月8日 AI 对话之二");
});

test("conversation lifecycle persists metadata, removes active rows, and supports history deletion", () => {
  assert.match(userCloudState, /__navaArchive: \{ version: 1, dayKey: archive\.dayKey/);
  assert.match(userCloudState, /persistConversationArchive/);
  assert.match(userCloudState, /ai_conversation_archives"\)\.delete\(\)\.eq\("user_id", userId\)\.eq\("id", archiveId\)/);
  assert.match(aiService, /ai_conversations"\)[\s\S]+\.delete\(\)[\s\S]+\.eq\("user_id", userId\)[\s\S]+\.in\("id"/);
  assert.match(aiScreen, /conversationNeedsDailyRollover\(conversation, deviceDayKey\)/);
  assert.equal(aiScreen.match(/prepareConversationForMessage\(\)/g)?.length, 3);
  assert.match(aiScreen, /archiveConsent\.current = profile\?\.ai_personalization_consent === true/);
  assert.match(aiScreen, /generateConversationTitle\(current, locale\)/);
  assert.match(aiScreen, /<ConversationHistoryCalendar/);
  assert.match(aiScreen, /onDelete=\{\(snapshot\) => \{ void removeArchivedConversation\(snapshot\); \}\}/);
  assert.doesNotMatch(aiScreen, /历史会话只读预览/);
  assert.match(aiScreen, /loadConversationArchive<ChatMessage>\(user\.id, selectedArchive\)/);
  assert.match(userCloudState, /order\("updated_at", \{ ascending: false \}\)/);
});
