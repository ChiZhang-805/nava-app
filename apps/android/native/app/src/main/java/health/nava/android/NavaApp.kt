package health.nava.android

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@Composable fun NavaApp(model: NavaModel) {
    val state by model.state.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var category by remember { mutableStateOf<JournalCategory?>(null) }
    var detail by remember { mutableStateOf<JournalRecord?>(null) }
    var editor by remember { mutableStateOf<JournalCategory?>(null) }
    LaunchedEffect(state.email) { tab = 0; category = null; detail = null; editor = null }
    BackHandler(editor != null || detail != null || category != null || tab != 0) {
        when { editor != null -> editor = null; detail != null -> detail = null; category != null -> category = null; else -> tab = 0 }
        model.clearFeedback()
    }
    NavaBackground(home = state.email != null && tab == 0 && category == null && editor == null && detail == null) {
        Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
            if (state.email == null) LoginPage(state, model::login)
            else {
                Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    if (state.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                    state.error?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 16.sp) }
                    when {
                        editor != null -> JournalEditor(editor!!, state, model::save) { editor = null; model.clearFeedback() }
                        detail != null -> RecordDetail(detail!!) { detail = null }
                        category != null -> {
                            NavaTitle(category!!.title) { category = null }
                            NavaPrimary("记录${category!!.title}") { editor = category; model.clearFeedback() }
                            RecordList(state.records.filter { it.category == category }, state.loaded, state.busy) { detail = it }
                        }
                        tab == 0 -> HomePage(state) { category = it }
                        tab == 1 -> {
                            NavaTitle("健康报告")
                            NavaCard { Text("我的记录", fontSize = 20.sp, fontWeight = FontWeight.Bold); Text("节律轨迹与周洞察暂未在此版本接入", color = NavaPalette.muted) }
                            RecordList(state.records, state.loaded, state.busy) { detail = it }
                        }
                        tab == 2 -> {
                            NavaTitle("瓦咪儿")
                            Image(painterResource(R.drawable.nava_mascot), "瓦咪儿", Modifier.fillMaxWidth().height(180.dp))
                            NavaCard { Text("对话暂未在此版本接入", fontSize = 18.sp); Text("已保存的记录可继续查看和补充", color = NavaPalette.muted) }
                        }
                        tab == 3 -> {
                            NavaTitle("成长任务")
                            NavaCard { Text("成长任务暂未在此版本接入", fontSize = 18.sp); Text("可在首页查看和补充记录", color = NavaPalette.muted) }
                        }
                        else -> SettingsPage(state.email!!, model::reload, model::logout)
                    }
                    Spacer(Modifier.height(12.dp))
                }
                if (editor == null && detail == null) NavaNav(tab) { tab = it; category = null; model.clearFeedback() }
            }
        }
    }
}

@Composable private fun LoginPage(state: NavaState, login: (String, String) -> Unit) {
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") } // No password saved to Bundle or disk.
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
        Spacer(Modifier.height(40.dp))
        Text("NAVA", Modifier.align(Alignment.CenterHorizontally), fontSize = 44.sp, fontWeight = FontWeight.Bold, color = NavaPalette.ink)
        Spacer(Modifier.height(32.dp))
        NavaCard {
            Text("登录", fontSize = 24.sp, fontWeight = FontWeight.Bold)
            OutlinedTextField(email, { email = it }, Modifier.fillMaxWidth(), label = { Text("邮箱") }, singleLine = true,
                shape = RoundedCornerShape(18.dp), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
            OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), label = { Text("密码") }, singleLine = true,
                shape = RoundedCornerShape(18.dp), visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
            state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            NavaPrimary(if (state.busy) "正在登录" else "登录", !state.busy && email.isNotBlank() && password.isNotEmpty()) { login(email, password) }
        }
    }
}

@Composable private fun HomePage(state: NavaState, select: (JournalCategory) -> Unit) {
    NavaTitle("首页")
    var today by remember { mutableStateOf(LocalDate.now().toString()) }
    LaunchedEffect(Unit) { while (true) { today = LocalDate.now().toString(); delay(30_000) } }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        JournalCategory.entries.chunked(3).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                row.forEach { module ->
                    NavaCard(Modifier.weight(1f).clickable { select(module) }) {
                        Icon(painterResource(categoryIcon(module)), null, Modifier.size(30.dp), tint = NavaPalette.ink)
                        Text(module.title, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                        val count = state.records.count { it.category == module && it.recordDate == today }
                        Text(if (!state.loaded) "—" else if (count > 0) "${count}条" else "未记录", fontSize = 20.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
    Image(painterResource(R.drawable.nava_mascot), "瓦咪儿", Modifier.fillMaxWidth().height(180.dp))
    NavaCard { Text("今天的记录", fontSize = 20.sp, fontWeight = FontWeight.Bold)
        RecordList(state.records.filter { it.recordDate == today }, state.loaded, state.busy) { select(it.category) }
    }
}

@Composable private fun RecordList(records: List<JournalRecord>, loaded: Boolean, busy: Boolean, open: (JournalRecord) -> Unit) {
    var visible by remember(records) { mutableIntStateOf(30) }
    if (records.isEmpty()) {
        Text(if (!loaded) if (busy) "正在读取记录" else "记录暂时未能读取" else "还没有记录", color = NavaPalette.muted, fontSize = 16.sp)
    } else records.take(visible).forEach { record ->
        NavaCard(Modifier.clickable { open(record) }) {
            Text("${record.recordDate}  ${record.category.title}", fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
            Text(record.summary, fontSize = 16.sp, color = NavaPalette.muted)
        }
    }
    if (records.size > visible) TextButton({ visible += 30 }) { Text("查看更多记录") }
}

@Composable private fun RecordDetail(record: JournalRecord, back: () -> Unit) {
    NavaTitle(record.category.title, back)
    NavaCard {
        Text(record.recordDate, fontSize = 20.sp)
        fieldsFor(record.category).forEach { field ->
            if (record.fields.has(field.key) && !record.fields.isNull(field.key)) {
                Text(field.title, color = NavaPalette.muted)
                val value = record.fields.get(field.key).toString()
                val minutes = value.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0 }
                Text(if (field.key == "durationMinutes" && minutes != null) formatDuration(minutes.toInt()) else value, fontSize = 18.sp)
            }
        }
        val savedTime = runCatching { Instant.parse(record.createdAt).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")) }.getOrDefault(record.createdAt)
        Text("保存时间 $savedTime", color = NavaPalette.muted, fontSize = 14.sp)
    }
}

@Composable private fun JournalEditor(category: JournalCategory, state: NavaState, save: (JournalDraft) -> Unit, back: () -> Unit) {
    var draft by remember(category) { mutableStateOf(JournalDraft(category)) }
    var review by remember { mutableStateOf(false) }
    var validation by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(state.savedId) { if (state.savedId == draft.id) back() }
    NavaTitle("记录${category.title}", back)
    NavaCard {
        OutlinedTextField(draft.recordDate, { draft = draft.copy(recordDate = it) }, Modifier.fillMaxWidth(), label = { Text(if (category == JournalCategory.SLEEP) "起床日期 YYYY-MM-DD" else "记录日期 YYYY-MM-DD") }, singleLine = true)
        if (category == JournalCategory.SLEEP) OutlinedTextField(draft.bedDate, { draft = draft.copy(bedDate = it) }, Modifier.fillMaxWidth(), label = { Text("入睡日期 YYYY-MM-DD") }, singleLine = true)
        if (category == JournalCategory.FOCUS) OutlinedTextField(draft.startTime, { draft = draft.copy(startTime = it) }, Modifier.fillMaxWidth(), label = { Text("开始时间 HH:mm") }, singleLine = true)
        fieldsFor(category).forEach { field ->
            if (field.choices.isNotEmpty()) {
                Text(field.title)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    field.choices.forEach { value -> FilterChip(selected = draft.values[field.key] == value, onClick = { draft = draft.copy(values = draft.values + (field.key to value)) }, label = { Text(value) }) }
                }
            } else OutlinedTextField(draft.values[field.key].orEmpty(), { draft = draft.copy(values = draft.values + (field.key to it)) }, Modifier.fillMaxWidth(),
                label = { Text(field.title + if (field.required) "" else "（选填）") }, shape = RoundedCornerShape(18.dp), minLines = 1, maxLines = if (field.numeric) 1 else 3,
                keyboardOptions = KeyboardOptions(keyboardType = if (field.numeric) KeyboardType.Decimal else KeyboardType.Text))
        }
        validation?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        NavaPrimary("确认记录", !state.busy) {
            try { draft.toRecord(); review = true; validation = null }
            catch (error: IllegalArgumentException) { validation = error.message }
        }
    }
    if (review) AlertDialog(onDismissRequest = { if (!state.busy) review = false },
        title = { Text("确认${category.title}记录") },
        text = { Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(draft.recordDate)
            fieldsFor(category).forEach { field -> draft.values[field.key]?.takeIf { it.isNotBlank() }?.let { Text("${field.title}：$it") } }
            if (category == JournalCategory.FOCUS) Text("开始时间：${draft.startTime}")
            state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        } },
        confirmButton = { TextButton({ save(draft) }, enabled = !state.busy) { Text(if (state.busy) "正在保存" else "保存") } },
        dismissButton = { TextButton({ review = false }, enabled = !state.busy) { Text("继续修改") } })
}

@Composable private fun SettingsPage(email: String, reload: () -> Unit, logout: () -> Unit) {
    val context = LocalContext.current
    var settingsError by remember { mutableStateOf<String?>(null) }
    NavaTitle("我的")
    NavaCard {
        Text(email, fontSize = 18.sp)
        TextButton(reload) { Text("同步记录", fontSize = 17.sp) }
        TextButton({
            try { context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))) }
            catch (_: ActivityNotFoundException) { settingsError = "暂时无法打开系统设置" }
            catch (_: SecurityException) { settingsError = "系统暂时不允许打开设置" }
        }) { Text("应用权限", fontSize = 17.sp) }
        settingsError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        NavaPrimary("退出登录", action = logout)
    }
}
