package health.nava.android

import androidx.annotation.DrawableRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Literal approved glacier tokens; no Material dynamic palette override. */
object NavaPalette {
    val ink = Color(0xFF071827)
    val muted = Color(0xFF5E7E8D)
    val accent = Color(0xFF0B809F)
    val accent2 = Color(0xFF2AA9A0)
    val surface = Color(0xC2F8FDFF)
    val line = Color(0xC2FFFFFF)
}
@Composable fun NavaTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = lightColorScheme(primary = NavaPalette.accent, onPrimary = Color.White,
        onSurface = NavaPalette.ink, surface = NavaPalette.surface, background = Color(0xFFDCEFF7),
        onBackground = NavaPalette.ink, secondary = NavaPalette.accent2), content = content)
}
@Composable fun NavaBackground(home: Boolean = false, content: @Composable BoxScope.() -> Unit) {
    Box(Modifier.fillMaxSize().background(Color(0xFFDCEFF7))) {
        Image(painterResource(if (home) R.drawable.nava_home_scene else R.drawable.nava_texture), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        content()
    }
}
@Composable fun NavaCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Surface(modifier.fillMaxWidth(), shape = RoundedCornerShape(28.dp), color = NavaPalette.surface, border = BorderStroke(1.dp, NavaPalette.line)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
    }
}
@Composable fun NavaTitle(title: String, back: (() -> Unit)? = null) {
    Box(Modifier.fillMaxWidth().heightIn(min = 52.dp), contentAlignment = Alignment.Center) {
        Text(title, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = NavaPalette.ink)
        if (back != null) TextButton(back, Modifier.align(Alignment.CenterStart).sizeIn(minWidth = 44.dp, minHeight = 44.dp)) { Text("返回") }
    }
}
@Composable fun NavaPrimary(title: String, enabled: Boolean = true, action: () -> Unit) {
    Button(action, Modifier.fillMaxWidth().heightIn(min = 54.dp), enabled = enabled,
        shape = RoundedCornerShape(22.dp), colors = ButtonDefaults.buttonColors(containerColor = NavaPalette.ink)) {
        Text(title, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
    }
}
@Composable fun NavaNav(selected: Int, onSelect: (Int) -> Unit) {
    val labels = listOf("首页", "报告", "瓦咪儿", "成长", "我的")
    val icons = listOf(R.drawable.nav_home, R.drawable.nav_record, R.drawable.nav_chat, R.drawable.nav_tasks, R.drawable.nav_profile)
    BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp)) {
        val geometry = navGeometry(maxWidth.value)
        val orb = geometry.orb.dp
        val item = geometry.item.dp
        Box(Modifier.fillMaxWidth().height(orb), contentAlignment = Alignment.Center) {
            Surface(Modifier.fillMaxWidth().height(72.dp), shape = RoundedCornerShape(50), color = Color(0x8FB9DDEF), border = BorderStroke(1.dp, NavaPalette.line)) {}
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                labels.forEachIndexed { index, label ->
                    val isSelected = selected == index
                    Surface(onClick = { onSelect(index) }, modifier = Modifier.size(if (index == 2) orb else item).testTag("nava-tab-$index").semantics { this.selected = isSelected; role = Role.Tab }, shape = CircleShape,
                        color = if (selected == index) Color(0xF0F8FDFF) else if (index == 2) Color(0xFFD4F2FC) else Color.Transparent) {
                        Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                            Icon(painterResource(icons[index]), if (index == 2) label else null, Modifier.size(if (index == 2) orb * .42f else 24.dp), tint = NavaPalette.ink)
                            if (index != 2) { Spacer(Modifier.height(5.dp)); Text(label, fontSize = 11.sp, color = NavaPalette.ink) }
                        }
                    }
                }
            }
        }
    }
}
@DrawableRes fun categoryIcon(category: JournalCategory) = when(category) {
    JournalCategory.MOOD -> R.drawable.module_mood
    JournalCategory.FACE -> R.drawable.module_face
    JournalCategory.FOCUS -> R.drawable.module_focus
    JournalCategory.SLEEP -> R.drawable.module_sleep
    JournalCategory.SPORT -> R.drawable.module_exercise
    JournalCategory.FOOD -> R.drawable.module_diet
}
