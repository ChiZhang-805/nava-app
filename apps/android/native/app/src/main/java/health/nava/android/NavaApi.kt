package health.nava.android

import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.net.URLEncoder
import java.io.ByteArrayOutputStream
import java.time.Instant
import java.time.ZoneId
import java.util.concurrent.ConcurrentHashMap
import org.json.JSONArray
import org.json.JSONObject

data class Session(val accessToken: String, val refreshToken: String, val userId: String, val email: String, val expiresAt: Long) {
    override fun toString() = "Session(redacted)"
}
data class ApiResponse(val status: Int, val body: String)
class ApiFailure(val status: Int, val code: String, override val message: String) : Exception(message)
fun interface Transport {
    fun call(method: String, url: String, headers: Map<String, String>, body: String?): ApiResponse
    fun cancel() {}
}

/** Every connection has finite timeouts, bounded responses and no redirect credential forwarding. */
class HttpTransport : Transport {
    private val active = ConcurrentHashMap.newKeySet<HttpURLConnection>()
    override fun cancel() { active.forEach { it.disconnect() }; active.clear() }
    override fun call(method: String, url: String, headers: Map<String, String>, body: String?): ApiResponse {
        val connection = URL(url).openConnection() as HttpURLConnection
        active.add(connection)
        try {
            connection.instanceFollowRedirects = false
            connection.requestMethod = method
            connection.connectTimeout = 15_000
            connection.readTimeout = 20_000
            headers.forEach(connection::setRequestProperty)
            if (body != null) {
                connection.doOutput = true
                connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val bytes = stream?.use {
                val output = ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (true) {
                    val count = it.read(buffer)
                    if (count < 0) break
                    if (output.size() + count > 2_000_000) throw ApiFailure(0, "response_too_large", "返回内容过大，请缩小查询范围")
                    output.write(buffer, 0, count)
                }
                output.toByteArray()
            } ?: byteArrayOf()
            return ApiResponse(status, bytes.toString(Charsets.UTF_8))
        } finally { active.remove(connection); connection.disconnect() }
    }
}

/** Supabase Auth + RLS REST + existing version-checked RPC; no direct table INSERT. */
class NavaApi(private val base: String, private val publicKey: String, private val transport: Transport = HttpTransport()) {
    init {
        require(URI(base).scheme == "https" && URI(base).host == "wxteapvwagvhhtrjrbim.supabase.co")
        require(publicKey.startsWith("sb_publishable_"))
    }
    fun cancel() = transport.cancel()
    private fun request(method: String, path: String, token: String? = null, body: JSONObject? = null): String {
        val headers = mutableMapOf("apikey" to publicKey, "Content-Type" to "application/json", "Accept" to "application/json")
        if (token != null) headers["Authorization"] = "Bearer $token"
        val response = transport.call(method, base.trimEnd('/') + path, headers, body?.toString())
        if (response.status !in 200..299) {
            val error = runCatching { JSONObject(response.body) }.getOrDefault(JSONObject())
            val code = error.optString("code", error.optString("error_code"))
            val message = when {
                code == "email_not_confirmed" -> "请先完成邮箱验证"
                response.status == 401 -> "登录已失效，请重新登录"
                code == "invalid_credentials" || response.status == 400 && path.startsWith("/auth/") -> "邮箱或密码不正确"
                response.status == 403 -> "暂时没有访问权限"
                response.status == 429 -> "操作较频繁，请稍后再试"
                response.status == 409 || code == "P0001" -> "记录可能已更新，请返回重新打开"
                response.status == 422 || code == "23514" -> "请检查填写内容后重试"
                else -> "暂时无法连接，请稍后重试"
            }
            throw ApiFailure(response.status, code, message)
        }
        return response.body
    }
    fun login(email: String, password: String): Session {
        require(Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$").matches(email.trim()) && password.isNotEmpty()) { "请输入有效邮箱和密码" }
        request("POST", "/functions/v1/auth-account-status", body = JSONObject().put("account", email.trim()).put("purpose", "login"))
        val result = JSONObject(request("POST", "/auth/v1/token?grant_type=password", body = JSONObject().put("email", email.trim()).put("password", password)))
        val user = result.getJSONObject("user")
        val session = Session(result.getString("access_token"), result.getString("refresh_token"), user.getString("id"), user.optString("email", email.trim()),
            result.optLong("expires_at", Instant.now().epochSecond + result.getLong("expires_in")))
        try { ensureProfile(session) } catch (error: Exception) { runCatching { logout(session) }; throw error }
        return session
    }
    private fun ensureProfile(session: Session) {
        val owner = URLEncoder.encode(session.userId, "UTF-8")
        val existing = JSONArray(request("GET", "/rest/v1/profiles?select=id&id=eq.$owner&limit=1", session.accessToken))
        if (existing.length() > 0) {
            if (existing.getJSONObject(0).getString("id") != session.userId) throw ApiFailure(403, "owner_mismatch", "无法确认账号资料")
            return
        }
        try { request("POST", "/rest/v1/profiles", session.accessToken, JSONObject().put("id", session.userId).put("username", session.email)) }
        catch (error: ApiFailure) { if (error.code != "23505") throw error }
    }
    fun refresh(session: Session): Session {
        val payload = try { request("POST", "/auth/v1/token?grant_type=refresh_token", body = JSONObject().put("refresh_token", session.refreshToken)) }
        catch (error: ApiFailure) {
            if (error.status in listOf(400, 401)) throw ApiFailure(401, error.code, "登录已失效，请重新登录")
            throw error
        }
        val result = JSONObject(payload)
        val user = result.getJSONObject("user")
        if (user.getString("id") != session.userId) throw ApiFailure(401, "session_changed", "请重新登录")
        return Session(result.getString("access_token"), result.getString("refresh_token"), session.userId, user.optString("email", session.email),
            result.optLong("expires_at", Instant.now().epochSecond + result.getLong("expires_in")))
    }
    fun logout(session: Session) { request("POST", "/auth/v1/logout?scope=local", session.accessToken) }
    fun records(session: Session): List<JournalRecord> {
        val rows = mutableListOf<JournalRecord>()
        var offset = 0
        while (true) {
            val owner = URLEncoder.encode(session.userId, "UTF-8")
            val response = JSONArray(request("GET", "/rest/v1/journal_entries?select=*&user_id=eq.$owner&order=record_date.desc,created_at.desc,id.asc&offset=$offset&limit=500", session.accessToken))
            for (i in 0 until response.length()) {
                val row = response.getJSONObject(i)
                if (row.getString("user_id") != session.userId) throw ApiFailure(403, "owner_mismatch", "无法确认记录归属")
                rows.add(JournalRecord.fromRow(row))
            }
            if (response.length() < 500) return rows
            offset += 500
        }
    }
    fun save(session: Session, draft: JournalDraft): JournalRecord {
        val args = JSONObject().put("p_record", draft.toRecord()).put("p_expected_version", draft.expectedVersion ?: JSONObject.NULL)
        val result = try {
            request("POST", "/rest/v1/rpc/nava_save_journal_entry_v2", session.accessToken,
                JSONObject(args.toString()).put("p_timezone", ZoneId.systemDefault().id))
        } catch (error: ApiFailure) {
            // Only an absent rolling-deployment endpoint permits the legacy fallback.
            if (error.code != "PGRST202") throw error
            request("POST", "/rest/v1/rpc/save_journal_entry", session.accessToken, args)
        }
        val row = JSONObject(result)
        if (row.getString("user_id") != session.userId || row.getString("id") != draft.id || row.getString("category") != draft.category.wire || row.getString("record_date") != draft.recordDate || row.getInt("version") < (draft.expectedVersion ?: 0) + 1) {
            throw ApiFailure(0, "invalid_receipt", "无法确认保存结果，请刷新记录后核对")
        }
        return JournalRecord.fromRow(row)
    }
}
