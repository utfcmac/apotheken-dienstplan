package de.apothekendienstplan.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.github.takahirom.roborazzi.captureRoboImage
import de.apothekendienstplan.app.data.Branch
import de.apothekendienstplan.app.data.Shift
import de.apothekendienstplan.app.data.Start
import de.apothekendienstplan.app.ui.DienstplanTheme
import de.apothekendienstplan.app.ui.LoginScreen
import de.apothekendienstplan.app.ui.ShiftsScreen
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.LocalDateTime

/** Bedienung der Ansichten; legt nebenbei Bilder unter build/bilder ab. */
@RunWith(RobolectricTestRunner::class)
class ScreenTest {
    @get:Rule val compose = createComposeRule()
    private val now = LocalDateTime.parse("2027-01-04T07:15")
    private val branch = Branch("Hauptapotheke", "Marktplatz 1, Musterstadt", "Hintereingang")
    private val start = Start(
        "Max", "Demo", "Muster-Apotheke",
        listOf(
            Shift("1", "2027-01-04", "08:30", "17:00", title = "PTA", branch = branch, confirmed = true),
            Shift("2", "2027-01-05", "08:30", "17:00", title = "PTA", branch = branch.copy(meetingPoint = null), notes = "Blisterlieferung annehmen"),
            Shift("3", "2027-01-16", "08:30", "08:30", endsNextDay = true, nightDuty = true, branch = branch),
        ),
    )
    private fun show(state: UiState.SignedIn, dark: Boolean = false, confirm: (String) -> Unit = {}, logout: () -> Unit = {}) =
        compose.setContent { DienstplanTheme(dark) { ShiftsScreen(state, {}, confirm, logout, {}, now) } }
    private fun picture(name: String) = compose.onRoot().captureRoboImage("build/bilder/$name.png")

    @Test fun shifts() {
        var confirmed = ""
        show(UiState.SignedIn(start, 0), confirm = { confirmed = it })
        compose.onNodeWithText("Heute, Montag, 4. Januar").assertIsDisplayed()
        compose.onNodeWithText("08:30–08:30 am Folgetag").assertIsDisplayed()
        picture("schichten")
        compose.onAllNodesWithText("Bestätigen")[0].performClick()
        assertEquals("2", confirmed)
    }

    @Test fun shiftsDarkOffline() {
        show(UiState.SignedIn(start, 1_798_900_000_000, problem = "Keine Verbindung zum Server. Prüfe Internet und Adresse."), dark = true)
        compose.onNodeWithText("Erneut versuchen").assertIsDisplayed()
        picture("ohne-netz-dunkel")
    }

    @Test fun logoutAsksFirst() {
        var out = 0
        show(UiState.SignedIn(start.copy(shifts = emptyList())), logout = { out++ })
        compose.onNodeWithText("Keine kommenden Schichten").assertIsDisplayed()
        compose.onNodeWithText("Abmelden").performClick()
        assertEquals(0, out)
        compose.onAllNodesWithText("Abmelden")[1].performClick()
        assertEquals(1, out)
    }

    @Test fun login() {
        var sent = listOf<String>()
        compose.setContent { DienstplanTheme(false) { LoginScreen(UiState.SignedOut(message = "E-Mail oder Passwort stimmt nicht."), false) { a, b, c -> sent = listOf(a, b, c) } } }
        compose.onNodeWithText("Adresse des Dienstplans").performTextInput("plan.example.org")
        compose.onNodeWithText("E-Mail").performTextInput("max@example.org")
        compose.onNodeWithText("Passwort").performTextInput("geheim")
        picture("anmelden")
        compose.onNodeWithText("Anmelden").performClick()
        assertEquals(listOf("plan.example.org", "max@example.org", "geheim"), sent)
    }

    @Test @Config(qualifiers = "de-w360dp-h640dp-xhdpi", fontScale = 2f) fun largeFontOnSmallPhone() {
        show(UiState.SignedIn(start, 0))
        compose.onNodeWithText("Heute, Montag, 4. Januar").assertIsDisplayed()
        picture("grosse-schrift")
    }
}
