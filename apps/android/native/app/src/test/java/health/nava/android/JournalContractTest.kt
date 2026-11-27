package health.nava.android

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate

class JournalContractTest {
    @Test fun `navigation reserves clearance at compact and large widths`() {
        listOf(320f, 360f, 375f, 390f, 430f).forEach { width ->
            val geometry = navGeometry(width - 28f)
            assertTrue(geometry.item in 50f..54f)
            assertTrue(geometry.orb in 76f..88f)
            assertTrue(geometry.gap >= 4f)
            assertEquals(width - 28f, geometry.item * 4f + geometry.orb + geometry.gap * 4f, .01f)
        }
    }
    @Test fun `all six supported categories use server field names`() {
        val values = mapOf(
            JournalCategory.MOOD to mapOf("mood" to "平静"),
            JournalCategory.FACE to mapOf("feeling" to "有些疲惫"),
            JournalCategory.FOCUS to mapOf("task" to "阅读", "durationMinutes" to "61"),
            JournalCategory.SPORT to mapOf("activity" to "散步", "durationMinutes" to "35", "startTime" to "10:30"),
            JournalCategory.SLEEP to mapOf("bedtime" to "23:00", "wakeTime" to "07:00"),
            JournalCategory.FOOD to mapOf("meal" to "午餐", "foods" to "黄瓜炒蛋", "mealTime" to "12:30")
        )
        values.forEach { (category, fields) ->
            val draft = JournalDraft(category = category, values = fields, startTime = "09:00")
            val json = draft.toRecord()
            assertEquals(category.wire, json.getString("category"))
            assertFalse(json.getBoolean("estimated"))
            assertEquals("manual", json.getString("source"))
            assertFalse(json.has("user_id"))
            assertFalse(json.has("created_at"))
        }
    }
    @Test fun `overnight sleep preserves both dates and duration`() {
        val day = LocalDate.now()
        val result = JournalDraft(JournalCategory.SLEEP, recordDate = day.toString(), bedDate = day.minusDays(1).toString(), values = mapOf("bedtime" to "23:03", "wakeTime" to "06:08")).toRecord().getJSONObject("data")
        assertEquals(425.0 / 60, result.getDouble("hours"), .0001)
        assertEquals(day.minusDays(1).toString(), result.getString("bedDate"))
        assertEquals(day.toString(), result.getString("wakeDate"))
    }
    @Test fun `invalid data never reaches transport`() {
        assertThrows(IllegalArgumentException::class.java) { JournalDraft(JournalCategory.MOOD, values = mapOf("mood" to " ")).toRecord() }
        assertThrows(IllegalArgumentException::class.java) { JournalDraft(JournalCategory.FOCUS, values = mapOf("task" to "阅读", "durationMinutes" to "NaN"), startTime = "10:00").toRecord() }
        assertThrows(IllegalArgumentException::class.java) { JournalDraft(JournalCategory.FOCUS, values = mapOf("task" to "阅读", "durationMinutes" to "721"), startTime = "10:00").toRecord() }
        assertThrows(IllegalArgumentException::class.java) { JournalDraft(JournalCategory.MOOD, recordDate = LocalDate.now().plusDays(1).toString(), values = mapOf("mood" to "平静")).toRecord() }
        assertThrows(IllegalArgumentException::class.java) { JournalDraft(JournalCategory.FOOD, values = mapOf("meal" to "午餐", "foods" to "米饭", "mealTime" to "25:00")).toRecord() }
        assertThrows(IllegalArgumentException::class.java) { JournalDraft(JournalCategory.SLEEP, bedDate = LocalDate.now().toString(), values = mapOf("bedtime" to "23:00", "wakeTime" to "07:00")).toRecord() }
    }
    @Test fun `minutes display once as hours and minutes`() {
        assertEquals("7小时5分钟", formatDuration(425)); assertEquals("1小时1分钟", formatDuration(61)); assertEquals("1小时", formatDuration(60)); assertEquals("35分钟", formatDuration(35))
    }
    @Test fun `record id stays stable across retry and values are not truncated`() {
        val draft = JournalDraft(JournalCategory.MOOD, values = mapOf("mood" to "平静", "reason" to "完成阅读"))
        assertEquals(draft.toRecord().getString("id"), draft.toRecord().getString("id"))
        assertEquals("完成阅读", draft.toRecord().getJSONObject("data").getString("reason"))
    }
    @Test fun `focus minutes reach the report aggregation without claiming task completion`() {
        val focus = JournalDraft(JournalCategory.FOCUS, values = mapOf("task" to "阅读", "durationMinutes" to "61"), startTime = "10:00").toRecord().getJSONObject("focus")
        assertEquals(61L * 60_000, focus.getLong("elapsedMs"))
        assertFalse(focus.has("taskCompleted"))
    }
}
