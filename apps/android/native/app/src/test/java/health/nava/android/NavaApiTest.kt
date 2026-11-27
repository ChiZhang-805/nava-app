package health.nava.android

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate

class NavaApiTest {
    private val session = Session("access-test", "refresh-test", "11111111-1111-4111-8111-111111111111", "fixture@example.test", 9999999999)
    private fun row(id: String = "22222222-2222-4222-8222-222222222222", owner: String = session.userId) = JSONObject().put("id", id).put("user_id", owner).put("category", "mood").put("record_date", LocalDate.now().toString()).put("fields", JSONObject().put("mood", "平静")).put("created_at", "2026-01-01T10:00:00Z").put("version", 1)
    private data class Call(val method: String, val url: String, val headers: Map<String, String>, val body: String?)
    private class Stub(val answer: (Call) -> ApiResponse) : Transport {
        val calls = mutableListOf<Call>()
        override fun call(method: String, url: String, headers: Map<String, String>, body: String?): ApiResponse {
            val call = Call(method, url, headers, body); calls.add(call); return answer(call)
        }
    }
    private fun api(transport: Transport) = NavaApi("https://wxteapvwagvhhtrjrbim.supabase.co", "sb_publishable_test", transport)
    @Test fun `query pages deterministic owner scoped rows without inventing empty success`() {
        val stub = Stub { call -> if (call.url.contains("offset=0")) ApiResponse(200, JSONArray().apply { repeat(500) { put(row()) } }.toString()) else ApiResponse(200, "[]") }
        assertEquals(500, api(stub).records(session).size)
        assertEquals(2, stub.calls.size)
        assertTrue(stub.calls[1].url.contains("offset=500"))
        assertTrue(stub.calls[0].url.contains("user_id=eq.${session.userId}"))
        assertTrue(stub.calls[0].url.contains("record_date.desc,created_at.desc,id.asc"))
        assertEquals("Bearer access-test", stub.calls[0].headers["Authorization"])
        assertThrows(ApiFailure::class.java) { api(Stub { ApiResponse(503, "{}") }).records(session) }
        assertThrows(ApiFailure::class.java) { api(Stub { ApiResponse(200, JSONArray().put(row(owner="other-user")).toString()) }).records(session) }
    }
    @Test fun `only absent v2 endpoint can use old save endpoint`() {
        val draft = JournalDraft(JournalCategory.MOOD, values = mapOf("mood" to "平静"))
        val stub = Stub { call -> if (call.url.endsWith("nava_save_journal_entry_v2")) ApiResponse(404, "{\"code\":\"PGRST202\"}") else ApiResponse(200, row(draft.id).toString()) }
        val saved = api(stub).save(session, draft)
        assertEquals(draft.id, saved.id); assertEquals(2, stub.calls.size)
        assertTrue(JSONObject(stub.calls[0].body!!).has("p_timezone"))
        assertFalse(JSONObject(stub.calls[1].body!!).has("p_timezone"))
        assertTrue(JSONObject(stub.calls[1].body!!).isNull("p_expected_version"))
        for (status in listOf(401, 403, 409, 429, 500)) {
            val failing = Stub { ApiResponse(status, "{\"code\":\"not_missing\"}") }
            assertThrows(ApiFailure::class.java) { api(failing).save(session, draft) }
            assertEquals(1, failing.calls.size)
        }
    }
    @Test fun `save receipt must match account and stable request id`() {
        val draft = JournalDraft(JournalCategory.MOOD, values = mapOf("mood" to "平静"))
        assertThrows(ApiFailure::class.java) { api(Stub { ApiResponse(200, row().toString()) }).save(session, draft) }
        assertThrows(ApiFailure::class.java) { api(Stub { ApiResponse(200, row(draft.id, "other-user").toString()) }).save(session, draft) }
    }
    @Test fun `login calls shared eligibility and ensures profile before publishing session`() {
        val stub = Stub { call -> when {
            call.url.contains("auth-account-status") -> ApiResponse(200, "{\"allowed\":true}")
            call.url.contains("/auth/v1/token") -> ApiResponse(200, JSONObject().put("access_token", "access-test").put("refresh_token", "refresh-test").put("expires_in", 3600).put("user", JSONObject().put("id", session.userId).put("email", session.email)).toString())
            else -> ApiResponse(200, JSONArray().put(JSONObject().put("id", session.userId)).toString())
        } }
        assertEquals(session.userId, api(stub).login(session.email, "fixture-password").userId)
        assertEquals(3, stub.calls.size)
        assertFalse(stub.calls[0].headers.containsKey("Authorization"))
        assertEquals("login", JSONObject(stub.calls[0].body!!).getString("purpose"))
    }
    @Test fun `refresh cannot switch owners or expose tokens through toString`() {
        val wrong = JSONObject().put("access_token", "new").put("refresh_token", "rotated").put("expires_in", 3600).put("user", JSONObject().put("id", "other-user"))
        assertThrows(ApiFailure::class.java) { api(Stub { ApiResponse(200, wrong.toString()) }).refresh(session) }
        assertFalse(session.toString().contains("access-test")); assertFalse(session.toString().contains("refresh-test"))
    }
}
