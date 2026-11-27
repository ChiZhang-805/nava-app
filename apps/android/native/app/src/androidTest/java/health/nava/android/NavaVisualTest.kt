package health.nava.android

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.dp
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

/** Run on a device >= 430dp wide. These are real Compose bounds, not Web screenshots. */
class NavaVisualTest {
    @get:Rule val compose = createComposeRule()
    @Test fun compactNavigationKeepsCircularTargetsClearOfMascotEntry() {
        compose.setContent { NavaTheme { Box(Modifier.width(320.dp)) { NavaNav(0) {} } } }
        val targets = (0..4).map { compose.onNodeWithTag("nava-tab-$it").getUnclippedBoundsInRoot() }
        targets.forEach { assertEquals(it.width.value, it.height.value, .01f) }
        assertEquals(50f, targets[0].width.value, .01f)
        assertEquals(76f, targets[2].width.value, .01f)
        assertTrue(targets[2].left.value - targets[1].right.value >= 3.99f)
        assertTrue(targets[3].left.value - targets[2].right.value >= 3.99f)
    }
    @Test fun navigationPublishesSelectedDestination() {
        compose.setContent {
            var selected by remember { mutableIntStateOf(0) }
            NavaTheme { NavaNav(selected) { selected = it } }
        }
        compose.onNodeWithTag("nava-tab-3").performClick()
        compose.onNodeWithTag("nava-tab-3").assertIsSelected()
        compose.onNodeWithTag("nava-tab-0").assertIsNotSelected()
        compose.onNodeWithText("成长").assertIsDisplayed()
        compose.onNodeWithTag("nava-tab-2").assertHasClickAction()
        compose.onNodeWithText("首页").assertIsDisplayed()
    }
}
