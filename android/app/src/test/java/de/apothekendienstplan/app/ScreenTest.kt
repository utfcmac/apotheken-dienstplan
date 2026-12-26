package de.apothekendienstplan.app

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.width
import com.github.takahirom.roborazzi.captureRoboImage
import de.apothekendienstplan.app.data.Absence
import de.apothekendienstplan.app.data.Absences
import de.apothekendienstplan.app.data.Branch
import de.apothekendienstplan.app.data.Category
import de.apothekendienstplan.app.data.Clock
import de.apothekendienstplan.app.data.HourEntry
import de.apothekendienstplan.app.data.Hours
import de.apothekendienstplan.app.data.Impact
import de.apothekendienstplan.app.data.Offer
import de.apothekendienstplan.app.data.Shift
import de.apothekendienstplan.app.data.Stamp
import de.apothekendienstplan.app.data.Start
import de.apothekendienstplan.app.data.Swap
import de.apothekendienstplan.app.data.VacationYear
import de.apothekendienstplan.app.ui.Actions
import de.apothekendienstplan.app.ui.DienstplanTheme
import de.apothekendienstplan.app.ui.LoginScreen
import de.apothekendienstplan.app.ui.HomeScreen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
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
    private val offer = Offer("a1", "2027-01-06", "08:30", "17:00", title = "PTA", branch = branch)
    private val loaded = 1_798_900_000_000
    private fun show(state: UiState.SignedIn, dark: Boolean = false, actions: Actions = Actions()) =
        compose.setContent { DienstplanTheme(dark) { HomeScreen(state, actions, now) { loaded + 125_000 } } }
    private fun picture(name: String) = compose.onRoot().captureRoboImage("build/bilder/$name.png")

    @Test fun shifts() {
        var confirmed = ""
        show(UiState.SignedIn(start, 0), actions = Actions(confirm = { confirmed = it }))
        compose.onNodeWithText("Heute, Montag, 4. Januar").assertIsDisplayed()
        compose.onNodeWithText("08:30–08:30 am Folgetag").assertIsDisplayed()
        picture("schichten")
        compose.onAllNodesWithText("Bestätigen")[0].performClick()
        assertEquals("2", confirmed)
    }

    @Test fun swapAsksFirstAndCanBeWithdrawn() {
        val offered = mutableListOf<String>()
        val withdrawn = mutableListOf<String>()
        val shifts = listOf(start.shifts[0].copy(from = "07:00"), start.shifts[1], start.shifts[2].copy(swap = Swap("t1")))
        show(UiState.SignedIn(start.copy(shifts = shifts), loaded), actions = Actions(offerSwap = { offered += it }, withdrawSwap = { withdrawn += it }))
        // Die laufende Schicht von heute laesst sich nicht mehr tauschen.
        compose.onAllNodesWithText("Zum Tausch anbieten").assertCountEquals(1)
        picture("tauschen")
        compose.onNodeWithText("Zum Tausch anbieten").performClick()
        assertEquals(0, offered.size)
        compose.onNode(isDialog()).captureRoboImage("build/bilder/tauschen-nachfrage.png")
        compose.onNodeWithText("Anbieten").performClick()
        assertEquals(listOf("2"), offered)
        compose.onNode(hasScrollToIndexAction()).performScrollToIndex(4)
        compose.onNodeWithText("Zum Tausch angeboten").assertIsDisplayed()
        compose.onNodeWithText("Zurückziehen").performClick()
        assertEquals(listOf("3"), withdrawn)
    }

    @Test fun absentShiftNeedsNoConfirmation() {
        show(UiState.SignedIn(start.copy(shifts = listOf(start.shifts[1].copy(unavailable = true))), 0))
        compose.onNodeWithText("Abwesend – die Leitung sucht Ersatz").assertIsDisplayed()
        compose.onAllNodesWithText("Bestätigen").assertCountEquals(0)
        compose.onAllNodesWithText("Zum Tausch anbieten").assertCountEquals(0)
    }

    @Test fun shiftsDarkOffline() {
        show(UiState.SignedIn(start, 1_798_900_000_000, problem = "Keine Verbindung zum Server. Prüfe Internet und Adresse."), dark = true)
        compose.onNodeWithText("Erneut versuchen").assertIsDisplayed()
        picture("ohne-netz-dunkel")
    }

    @Test fun logoutAsksFirst() {
        var out = 0
        show(UiState.SignedIn(start.copy(shifts = emptyList())), actions = Actions(logout = { out++ }))
        compose.onNodeWithText("Keine kommenden Schichten").assertIsDisplayed()
        compose.onNodeWithContentDescription("Menü").performClick()
        compose.onNodeWithText("Abmelden").performClick()
        assertEquals(0, out)
        compose.onNodeWithText("Dein Plan wird von diesem Handy gelöscht.").assertIsDisplayed()
        compose.onNodeWithText("Abmelden").performClick()
        assertEquals(1, out)
    }

    @Test fun offerAsksBeforeAnswering() {
        val sent = mutableListOf<Pair<String, Boolean>>()
        show(UiState.SignedIn(start.copy(offers = listOf(offer)), loaded), actions = Actions(answer = { id, yes -> sent += id to yes }))
        picture("einspringen")
        compose.onNodeWithContentDescription("1 Anfrage", useUnmergedTree = true).assertExists()
        compose.onNodeWithText("Ja, ich kann").performClick()
        assertEquals(0, sent.size)
        compose.onNode(isDialog()).captureRoboImage("build/bilder/einspringen-nachfrage.png")
        compose.onNodeWithText("Übernehmen").performClick()
        compose.onNodeWithText("Nein").performClick()
        compose.onNodeWithText("Abbrechen").performClick()
        assertEquals(listOf("a1" to true), sent)
    }

    @Test fun offerRemindsOfOwnEntry() {
        val hint = "Deine Angabe für diesen Tag: nur 08:00–12:00 verfügbar."
        show(UiState.SignedIn(start.copy(offers = listOf(offer.copy(hint = hint))), loaded))
        compose.onNodeWithText(hint).assertIsDisplayed()
        picture("einspringen-hinweis")
        compose.onNodeWithText("Ja, ich kann").performClick()
        compose.onNodeWithText("$hint Du wirst sofort eingeteilt, und die Schicht gilt als bestätigt.").assertIsDisplayed()
    }

    @Test fun newOfferIsVisibleUnlessScrolled() {
        val long = start.copy(shifts = (4..28).map { Shift("s$it", "2027-01-%02d".format(it), "08:30", "17:00", title = "PTA", branch = branch) })
        var state by mutableStateOf(UiState.SignedIn(long, loaded))
        compose.setContent { DienstplanTheme { HomeScreen(state, Actions(), now) { loaded } } }
        compose.onNodeWithText("Heute, Montag, 4. Januar").assertIsDisplayed()
        state = state.copy(start = long.copy(offers = listOf(offer)))
        compose.onNodeWithText("Kannst du einspringen?").assertIsDisplayed()

        compose.onNode(hasScrollToIndexAction()).performScrollToIndex(12)
        state = state.copy(start = long.copy(offers = listOf(offer, offer.copy(id = "a2"))))
        compose.waitForIdle()
        compose.onAllNodesWithText("Kannst du einspringen?").assertCountEquals(0)
    }

    @Test fun pushIsOffered() {
        var on = 0
        var later = 0
        show(UiState.SignedIn(start, loaded, push = PushStatus.OFF, offerPush = true), actions = Actions(enablePush = { on++ }, postponePush = { later++ }))
        picture("push-frage")
        compose.onNodeWithText("Einschalten").performClick()
        compose.onNodeWithText("Nicht jetzt").performClick()
        assertEquals(1 to 1, on to later)
    }

    @Test fun clockRunsAndStopsOnlyAfterAsking() {
        val sent = mutableListOf<Stamp>()
        show(UiState.SignedIn(start.copy(clock = Clock("2027-01-04", "07:01", workedSeconds = 3 * 3600 + 58 * 60, breakSeconds = 1800)), loaded, tab = Tab.CLOCK), actions = Actions(stamp = { sent += it }))
        compose.onNodeWithText("4:00 Std.").assertIsDisplayed()
        compose.onNodeWithText("Seit 07:01 Uhr · Pause 0:30 Std.").assertIsDisplayed()
        picture("stempeln")
        compose.onNodeWithText("Pause beginnen").performClick()
        compose.onNodeWithText("Ausstempeln").performClick()
        assertEquals(listOf(Stamp.PAUSE), sent)
        compose.onAllNodesWithText("Ausstempeln")[1].performClick()
        assertEquals(listOf(Stamp.PAUSE, Stamp.STOP), sent)
    }

    private val hours = Hours(150, "2027-01-03", listOf(
        HourEntry("h1", "2027-01-02", 45, "Lieferung kam später", "PENDING"),
        HourEntry("h2", "2026-12-30", -30, "Früher gegangen", "APPROVED"),
    ))

    @Test fun decisionIsAnnounced() {
        show(UiState.SignedIn(start.copy(hours = hours), loaded, tab = Tab.CLOCK, news = "Minusstunden genehmigt\n−0:30 Std. am 30.12.2026"))
        compose.onNodeWithText("Minusstunden genehmigt", substring = true).assertIsDisplayed()
        picture("entscheidung")
    }

    @Test fun hoursAreShownAndWithdrawn() {
        var withdrawn = ""
        var opened = 0
        show(UiState.SignedIn(start.copy(hours = hours), loaded, tab = Tab.CLOCK), actions = Actions(openHours = { opened++ }, withdrawHours = { withdrawn = it }))
        compose.onNodeWithText("+2:30 Std.").assertIsDisplayed()
        compose.onNodeWithText("−0:30 Std.").assertIsDisplayed()
        compose.onNodeWithText("Stunden").assertIsDisplayed()
        picture("stundenkonto")
        compose.onNodeWithText("Stundenabweichung melden").performClick()
        assertEquals(1, opened)
        compose.onNodeWithText("Zurückziehen").performClick()
        assertEquals("", withdrawn)
        compose.onAllNodesWithText("Zurückziehen")[1].performClick()
        assertEquals("h1", withdrawn)
    }

    @Test fun hoursForm() {
        val sent = mutableListOf<List<Any>>()
        show(UiState.SignedIn(start, loaded, tab = Tab.CLOCK, hoursForm = HoursForm(problem = "Genau das ist schon eingetragen.")), actions = Actions(sendHours = { a, b, c -> sent += listOf(a, b, c) }))
        compose.onNodeWithText("Meldung senden").performScrollTo().performClick()
        assertEquals(0, sent.size)
        compose.onNodeWithText("Bitte Stunden oder Minuten eintragen.").assertExists()
        compose.onNodeWithText("Kürzer gearbeitet").performScrollTo().performClick()
        compose.onNodeWithText("Stunden").performTextInput("1")
        compose.onNodeWithText("Minuten").performTextInput("30")
        compose.onNodeWithText("Grund").performTextInput("Ar")
        compose.onNodeWithText("Bitte einen Grund mit mindestens 3 Zeichen eintragen.").assertExists()
        compose.onNodeWithText("Grund").performTextInput("zttermin")
        compose.onNodeWithText("Bitte einen Grund", substring = true).assertDoesNotExist()
        picture("stunden-melden")
        compose.onNodeWithText("Meldung senden").performScrollTo().performClick()
        assertEquals(listOf(listOf<Any>(now.toLocalDate(), -90, "Arzttermin")), sent)
    }

    @Test fun hoursBeforeTheAccountStartsAreNotSent() {
        val sent = mutableListOf<Int>()
        show(UiState.SignedIn(start.copy(hours = Hours(start = "2027-01-11")), loaded, tab = Tab.CLOCK, hoursForm = HoursForm()), actions = Actions(sendHours = { _, b, _ -> sent += b }))
        compose.onNode(hasText("Stunden") and hasSetTextAction()).performTextInput("25")
        compose.onNodeWithText("Grund").performTextInput("Inventur")
        compose.onNodeWithText("Das Stundenkonto beginnt erst am 11.01.2027.").assertExists()
        compose.onNodeWithText("Meldung senden").performScrollTo().performClick()
        assertEquals(0, sent.size)
    }

    @Test fun approvalForTodaySaysWhenItCounts() {
        show(UiState.SignedIn(start.copy(hours = Hours(0, "2027-01-03", listOf(HourEntry("h9", "2027-01-04", 30, "Lieferung", "APPROVED")))), loaded, tab = Tab.CLOCK))
        compose.onNodeWithText("Zählt ab morgen für das Stundenkonto.").assertExists()
    }

    @Test fun forgottenClockIsPointedOut() {
        show(UiState.SignedIn(start.copy(clock = Clock("2027-01-02", "08:00", paused = true, workedSeconds = 60)), loaded, tab = Tab.CLOCK), dark = true)
        compose.onNodeWithText("In der Pause").assertIsDisplayed()
        compose.onNodeWithText("Ausstempeln vergessen?", substring = true).assertIsDisplayed()
        picture("stempeln-vergessen-dunkel")
    }

    @Test fun clockedOut() {
        var stamped: Stamp? = null
        show(UiState.SignedIn(start, loaded, tab = Tab.CLOCK), actions = Actions(stamp = { stamped = it }))
        picture("nicht-eingestempelt")
        compose.onNodeWithText("Einstempeln").performClick()
        assertEquals(Stamp.START, stamped)
    }

    private val absences = Absences(
        listOf(Category("k1", "Urlaub", true), Category("k2", "Fortbildung"), Category("k3", "Krank"), Category("k4", "Überstundenabbau")),
        listOf(
            Absence("u1", "2027-01-01", "2027-01-01", "Krank", "APPROVED"),
            Absence("u2", "2027-02-08", "2027-02-12", "Urlaub", "APPROVED", "Skifahren"),
            Absence("u3", "2027-05-14", "2027-05-14", "Urlaub", "PENDING"),
            Absence("u4", "2027-07-05", "2027-07-23", "Urlaub", "DECLINED"),
        ),
        listOf(VacationYear(2027, 30.5, 5, 1, 25.5), VacationYear(2028, 30.0, remaining = 30.0)),
    )

    @Test fun absenceList() {
        var withdrawn = ""
        show(UiState.SignedIn(start.copy(userId = "x"), loaded, tab = Tab.ABSENCES, absences = absences), actions = Actions(withdraw = { withdrawn = it }))
        compose.onNodeWithText("25,5 Tage").assertIsDisplayed()
        compose.onNodeWithText("5 Tage von 30,5 Tagen genehmigt · 1 Tag beantragt").assertIsDisplayed()
        picture("abwesenheit")
        compose.onNodeWithText("Zurückziehen").performClick()
        assertEquals("", withdrawn)
        compose.onAllNodesWithText("Zurückziehen")[1].performClick()
        assertEquals("u3", withdrawn)
    }

    @Test fun absenceForm() {
        var sent = listOf<Any>()
        val impact = Impact(listOf(Impact.Blocked("Inventur", "2027-03-02", "2027-03-02")), listOf(Impact.Cost(2027, 5, 20.5)), listOf(Impact.Overlap("Krank", "2027-03-01", "2027-03-01", note = "Zählt nicht als Urlaub.")))
        val state = UiState.SignedIn(start, loaded, tab = Tab.ABSENCES, absences = absences, form = AbsenceForm(impact))
        val from = java.time.LocalDate.parse("2027-03-01")
        compose.setContent { DienstplanTheme(false) { androidx.compose.material3.Surface { de.apothekendienstplan.app.ui.AbsenceFormTab(state, state.form!!, Actions(sendForm = { a, b, c, d -> sent = listOf(a, b, c, d) }), androidx.compose.foundation.layout.PaddingValues(), from to from.plusDays(4)) } } }
        compose.onNodeWithText("Danach bleiben 20,5 Tage für 2027.").assertIsDisplayed()
        compose.onNodeWithText("Überschneidet sich mit „Krank“ (01.03.2027, genehmigt). Zählt nicht als Urlaub.").assertIsDisplayed()
        compose.onNodeWithText("Fortbildung").performClick()
        compose.onNodeWithText("Anmerkung (freiwillig)").performTextInput("Kongress")
        picture("antrag")
        compose.onNodeWithText("An die Leitung senden").performScrollTo().performClick()
        assertEquals(listOf(from, from.plusDays(4), "k2", "Kongress"), sent)
    }

    @Test fun pickingDays() {
        show(UiState.SignedIn(start, loaded, tab = Tab.ABSENCES, absences = absences, form = AbsenceForm()))
        compose.onNodeWithText("Zeitraum wählen").performClick()
        compose.onNodeWithText("Ersten und letzten Tag antippen").assertIsDisplayed()
        compose.onNode(isDialog()).captureRoboImage("build/bilder/kalender.png")
        compose.onAllNodesWithText("Abbrechen")[0].assertExists()
    }

    @Test @Config(qualifiers = "de-w360dp-h640dp-xhdpi", fontScale = 2f) fun everydayWithLargeFont() {
        show(UiState.SignedIn(start.copy(offers = listOf(offer)), loaded))
        compose.onNodeWithText("Kannst du einspringen?").assertIsDisplayed()
        picture("einspringen-grosse-schrift")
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
        val layouts = mutableListOf<TextLayoutResult>()
        compose.onNodeWithText("Abwesenheit", useUnmergedTree = true).performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
        val label = layouts.single()
        val room = compose.onNodeWithText("Abwesenheit").getUnclippedBoundsInRoot().width
        val needed = with(compose.density) { label.multiParagraph.maxIntrinsicWidth.toDp() }
        assertTrue("Reiter abgeschnitten: braucht $needed, hat $room, ${label.lineCount} Zeilen, Bild ${label.size}", needed <= room && label.lineCount == 1)
        picture("grosse-schrift")
    }
}
