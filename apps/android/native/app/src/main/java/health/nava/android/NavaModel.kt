package health.nava.android

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant

data class NavaState(val email: String? = null, val records: List<JournalRecord> = emptyList(), val busy: Boolean = false, val loaded: Boolean = false, val error: String? = null, val savedId: String? = null)

class NavaModel(private val api: NavaApi = NavaApi(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_PUBLIC_KEY)) : ViewModel() {
    private val mutable = MutableStateFlow(NavaState())
    val state = mutable.asStateFlow()
    private var session: Session? = null // In-memory only. Process death requires login; never plaintext persistence.
    private var generation = 0L
    private var requestJob: Job? = null

    fun login(email: String, password: String) {
        if (mutable.value.busy) return
        val epoch = ++generation
        mutable.value = NavaState(busy = true)
        requestJob = viewModelScope.launch {
            try {
                val result = withContext(Dispatchers.IO) { api.login(email, password) }
                if (generation != epoch) return@launch
                session = result
                mutable.value = NavaState(email = result.email)
                reload()
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (error: Exception) { if (generation == epoch) mutable.value = NavaState(error = message(error)) }
        }
    }
    fun clearFeedback() { mutable.value = mutable.value.copy(error = null, savedId = null) }
    fun reload() = authenticated { auth ->
        val rows = api.records(auth)
        return@authenticated { mutable.value = mutable.value.copy(records = rows, loaded = true) }
    }
    fun save(draft: JournalDraft) = authenticated { auth ->
        val saved = api.save(auth, draft)
        return@authenticated { mutable.value = mutable.value.copy(records = (listOf(saved) + mutable.value.records.filter { it.id != saved.id }).sortedWith(compareByDescending<JournalRecord> { it.recordDate }.thenByDescending { it.createdAt }.thenBy { it.id }), savedId = saved.id) }
    }
    // One active authenticated operation makes refresh single-flight. Epoch guards reject stale account responses.
    private fun authenticated(work: (Session) -> (() -> Unit)) {
        if (mutable.value.busy) return
        val current = session ?: return
        val epoch = generation
        mutable.value = mutable.value.copy(busy = true, error = null, savedId = null)
        requestJob = viewModelScope.launch {
            try {
                var auth = current
                var refreshed = false
                val apply = withContext(Dispatchers.IO) {
                    if (auth.expiresAt <= Instant.now().epochSecond + 30) { auth = api.refresh(auth); refreshed = true }
                    try { work(auth) } catch (error: ApiFailure) {
                        if (error.status != 401 || refreshed) throw error
                        auth = api.refresh(auth)
                        work(auth)
                    }
                }
                if (generation != epoch) return@launch
                session = auth
                apply()
                mutable.value = mutable.value.copy(busy = false)
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (error: Exception) {
                if (generation != epoch) return@launch
                if (error is ApiFailure && (error.status == 401 || error.code == "refresh_token_not_found" || error.code == "refresh_token_already_used")) {
                    session = null; generation++
                    mutable.value = NavaState(error = "登录已失效，请重新登录")
                } else mutable.value = mutable.value.copy(busy = false, error = message(error))
            }
        }
    }
    fun logout() {
        val old = session
        generation++
        requestJob?.cancel()
        api.cancel()
        session = null
        mutable.value = NavaState()
        if (old != null) viewModelScope.launch(Dispatchers.IO) { runCatching { api.logout(old) } }
    }
    override fun onCleared() { generation++; api.cancel(); session = null }
    private fun message(error: Exception) = when(error) {
        is ApiFailure -> error.message
        is IllegalArgumentException -> error.message ?: "请检查填写内容"
        else -> "网络连接失败，填写内容仍保留，请重试"
    }
}
