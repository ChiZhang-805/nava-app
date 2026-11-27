import { parseChatSticker } from "./chatStickers.ts";

export function shouldExtractHealthData(message: string) {
  const text = message.trim();
  if (!text || parseChatSticker(text)) return false;
  if (/记录|记一下|帮我记|保存(?:一下)?|log\b|record\b|save\b/i.test(text)) return true;
  if (/(?:昨晚|今晚|今天|刚刚|刚才|早上|中午|下午|晚上).{0,18}(?:睡了|醒了|入睡|起床|开心|难过|焦虑|生气|压力|跑了|走了|运动了|训练了|专注了|学习了|吃了|喝了)/i.test(text)) return true;
  if (/(?:早餐|午餐|晚餐|加餐|宵夜).{0,12}(?:吃|喝|是|有)|(?:吃了|喝了).{1,40}/i.test(text)) return true;
  const healthTopic = /睡眠|睡了|入睡|起床|运动|跑步|步数|专注|番茄钟|心情|情绪|体重|血压|心率|热量|蛋白质|碳水|脂肪|kcal|calorie|sleep|workout|exercise|mood|focus|weight|heart rate/i.test(text);
  const measurement = /\d+(?:\.\d+)?\s*(?:分钟|小时|点|次|步|公里|千米|kg|公斤|斤|克|g|ml|毫升|千卡|kcal|分|级|h|hr|min|km|steps?)/i.test(text);
  return healthTopic && measurement;
}
