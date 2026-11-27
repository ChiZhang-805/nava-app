package health.nava.android

import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.util.UUID
import org.json.JSONObject

enum class JournalCategory(val wire: String, val title: String, val icon: String) {
    MOOD("mood", "情绪", "mood"), FACE("face", "面部", "face"), FOCUS("focus", "专注", "focus"),
    SLEEP("sleep", "睡眠", "sleep"), SPORT("sport", "运动", "exercise"), FOOD("food", "饮食", "diet");
    companion object { fun fromWire(wire: String) = entries.first { it.wire == wire } }
}
data class JournalField(val key: String, val title: String, val limit: Int, val required: Boolean = false, val numeric: Boolean = false, val choices: List<String> = emptyList())

/** Same canonical field names and bounds as valid_journal_fields; no analysis or invented scores. */
fun fieldsFor(category: JournalCategory): List<JournalField> = when(category) {
    JournalCategory.MOOD -> listOf(JournalField("mood", "此刻心情", 60, true), JournalField("reason", "影响心情的事", 60), JournalField("notes", "补充", 32))
    JournalCategory.FACE -> listOf(JournalField("feeling", "面部自我感受", 40, true), JournalField("eyeArea", "眼部状态", 50), JournalField("skinAppearance", "皮肤状态", 60), JournalField("notes", "补充", 32))
    JournalCategory.FOCUS -> listOf(JournalField("task", "专注事项", 60, true), JournalField("durationMinutes", "持续分钟", 720, true, true), JournalField("notes", "补充", 60))
    JournalCategory.SPORT -> listOf(JournalField("activity", "运动项目", 40, true), JournalField("durationMinutes", "持续分钟", 1440, true, true), JournalField("startTime", "开始时间 HH:mm", 5, true), JournalField("notes", "身体感受", 60))
    JournalCategory.SLEEP -> listOf(JournalField("bedtime", "入睡时间 HH:mm", 5, true), JournalField("wakeTime", "起床时间 HH:mm", 5, true), JournalField("quality", "睡眠感受", 60), JournalField("notes", "补充", 32))
    JournalCategory.FOOD -> listOf(JournalField("meal", "餐次", 8, true, choices = listOf("早餐", "午餐", "晚餐", "加餐")), JournalField("foods", "吃了什么", 60, true), JournalField("portion", "份量", 50), JournalField("mealTime", "用餐时间 HH:mm", 5, true), JournalField("notes", "补充", 32))
}

data class JournalRecord(val id: String, val category: JournalCategory, val recordDate: String, val fields: JSONObject, val createdAt: String, val version: Int, val focus: JSONObject?) {
    companion object {
        fun fromRow(row: JSONObject) = JournalRecord(row.getString("id"), JournalCategory.fromWire(row.getString("category")), row.getString("record_date"), row.getJSONObject("fields"), row.getString("created_at"), row.getInt("version"), row.optJSONObject("focus"))
    }
    val summary: String get() = fieldsFor(category).mapNotNull { field ->
        if (!fields.has(field.key) || fields.isNull(field.key)) null else fields.opt(field.key)?.toString()?.takeIf { it.isNotBlank() }?.let { value ->
            if (field.key == "durationMinutes") formatDuration(value.toDoubleOrNull()?.toInt() ?: 0) else value
        }
    }.joinToString(" · ")
}

fun formatDuration(minutes: Int): String = if (minutes < 60) "${minutes}分钟" else if (minutes % 60 == 0) "${minutes / 60}小时" else "${minutes / 60}小时${minutes % 60}分钟"

data class JournalDraft(
    val category: JournalCategory,
    val id: String = UUID.randomUUID().toString(),
    val recordDate: String = LocalDate.now().toString(),
    val values: Map<String, String> = emptyMap(),
    val startTime: String = "",
    val bedDate: String = LocalDate.now().minusDays(1).toString(),
    val expectedVersion: Int? = null,
) {
    fun validatedFields(): JSONObject {
        val day = runCatching { LocalDate.parse(recordDate) }.getOrElse { throw IllegalArgumentException("请选择有效日期") }
        require(!day.isAfter(LocalDate.now())) { "不能记录未来日期" }
        val data = JSONObject()
        for (field in fieldsFor(category)) {
            val value = values[field.key]?.trim().orEmpty()
            require(!field.required || value.isNotEmpty()) { "请填写${field.title}" }
            if (value.isEmpty()) continue
            if (field.numeric) {
                val number = value.toDoubleOrNull()
                require(number != null && number.isFinite() && number > 0 && number <= field.limit) { "${field.title}应在1到${field.limit}之间" }
                data.put(field.key, number)
            } else {
                require(value.codePointCount(0, value.length) <= field.limit) { "${field.title}最多${field.limit}字" }
                require(field.choices.isEmpty() || value in field.choices) { "请选择${field.title}" }
                if (field.key in listOf("bedtime", "wakeTime", "startTime", "mealTime")) checkedTime(value)
                data.put(field.key, value)
            }
        }
        if (category == JournalCategory.SLEEP) {
            val startDay = runCatching { LocalDate.parse(bedDate) }.getOrElse { throw IllegalArgumentException("请选择有效入睡日期") }
            val start = LocalDateTime.of(startDay, checkedTime(data.getString("bedtime"))).atZone(ZoneId.systemDefault())
            val end = LocalDateTime.of(day, checkedTime(data.getString("wakeTime"))).atZone(ZoneId.systemDefault())
            val minutes = Duration.between(start, end).toMinutes()
            require(minutes in 1..1440) { "起床应在入睡之后且睡眠不超过24小时" }
            data.put("bedDate", startDay.toString()).put("wakeDate", day.toString()).put("hours", minutes / 60.0)
                .put("startedAt", start.toInstant().toString()).put("endedAt", end.toInstant().toString())
        }
        return data
    }
    fun toRecord(): JSONObject {
        val fields = validatedFields()
        val record = JSONObject().put("id", id).put("category", category.wire).put("recordDate", recordDate).put("data", fields).put("source", "manual").put("estimated", false)
        if (category == JournalCategory.FOCUS) {
            val startedAt = LocalDateTime.of(LocalDate.parse(recordDate), checkedTime(startTime)).atZone(ZoneId.systemDefault()).toInstant()
            record.put("focus", JSONObject().put("startedAt", startedAt.toString()).put("endedAt", startedAt.plusSeconds((fields.getDouble("durationMinutes") * 60).toLong()).toString())
                .put("elapsedMs", (fields.getDouble("durationMinutes") * 60_000).toLong()))
        }
        return record
    }
}

private fun checkedTime(value: String): LocalTime {
    require(Regex("^([01][0-9]|2[0-3]):[0-5][0-9]$").matches(value)) { "时间请使用 HH:mm 格式" }
    return LocalTime.parse(value)
}
