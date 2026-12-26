package de.apothekendienstplan.app.ui

import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.core.view.WindowCompat
import de.apothekendienstplan.app.PushStatus
import de.apothekendienstplan.app.R
import de.apothekendienstplan.app.Tab
import de.apothekendienstplan.app.UiState
import de.apothekendienstplan.app.data.BERLIN
import de.apothekendienstplan.app.data.Stamp
import java.time.LocalDate
import java.time.LocalDateTime

/** Alles, was die Ansichten ausloesen koennen. */
class Actions(
    val refresh: () -> Unit = {},
    val show: (Tab) -> Unit = {},
    val confirm: (String) -> Unit = {},
    val offerSwap: (String) -> Unit = {},
    val withdrawSwap: (String) -> Unit = {},
    val answer: (String, Boolean) -> Unit = { _, _ -> },
    val stamp: (Stamp) -> Unit = {},
    val openForm: () -> Unit = {},
    val closeForm: () -> Unit = {},
    val checkForm: (LocalDate?, LocalDate?, String) -> Unit = { _, _, _ -> },
    val sendForm: (LocalDate, LocalDate, String, String) -> Unit = { _, _, _, _ -> },
    val withdraw: (String) -> Unit = {},
    val openHours: () -> Unit = {},
    val closeHours: () -> Unit = {},
    val sendHours: (LocalDate, Int, String) -> Unit = { _, _, _ -> },
    val withdrawHours: (String) -> Unit = {},
    val enablePush: () -> Unit = {},
    val disablePush: () -> Unit = {},
    val postponePush: () -> Unit = {},
    val openPushSettings: () -> Unit = {},
    val logout: () -> Unit = {},
    val noticeShown: () -> Unit = {},
    val newsShown: () -> Unit = {},
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(state: UiState.SignedIn, actions: Actions, now: LocalDateTime = LocalDateTime.now(BERLIN), wallClock: () -> Long = System::currentTimeMillis) {
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(state.notice) {
        state.notice?.let {
            snackbar.showSnackbar(it)
            actions.noticeShown()
        }
    }
    // Wartet, bis ein Hinweis zur eigenen Aktion wieder weg ist.
    LaunchedEffect(state.news) {
        state.news?.let {
            snackbar.showSnackbar(it, duration = SnackbarDuration.Long)
            actions.newsShown()
        }
    }
    // Zurueck fuehrt erst aus dem Formular, dann zu den Schichten, dann aus der App.
    BackHandler(state.form != null || state.hoursForm != null || state.tab != Tab.SHIFTS) {
        if (state.form != null) actions.closeForm() else if (state.hoursForm != null) actions.closeHours() else actions.show(Tab.SHIFTS)
    }
    Scaffold(
        topBar = { TopBar(state, actions) },
        bottomBar = { BottomBar(state, now, actions.show) },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { inner ->
        PullToRefreshBox(state.loading, actions.refresh, Modifier.fillMaxSize().padding(top = inner.calculateTopPadding())) {
            when (state.tab) {
                Tab.SHIFTS -> ShiftsTab(state, actions, now, inner)
                Tab.CLOCK -> if (state.hoursForm == null) ClockTab(state, actions, now.toLocalDate(), wallClock, inner) else HoursFormTab(state.hoursForm, actions, now.toLocalDate(), inner, state.start?.hours?.firstDay)
                Tab.ABSENCES -> if (state.form == null) AbsencesTab(state, actions, now.toLocalDate(), inner) else AbsenceFormTab(state, state.form, actions, inner)
            }
        }
    }
}

/** Helle Uhr und Symbole auf der dunklen Kopfzeile. Beim Verlassen (Anmeldung) gilt wieder die vorige Farbe. */
@Composable
private fun LightStatusBarIcons() {
    val view = LocalView.current
    val window = LocalActivity.current?.window ?: return
    DisposableEffect(window, view) {
        val bars = WindowCompat.getInsetsController(window, view)
        val before = bars.isAppearanceLightStatusBars
        bars.isAppearanceLightStatusBars = false
        onDispose { bars.isAppearanceLightStatusBars = before }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TopBar(state: UiState.SignedIn, actions: Actions) {
    var menu by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    if (leaving) Ask("Abmelden?", "Dein Plan wird von diesem Handy gelöscht.", "Abmelden", { leaving = false }, actions.logout)
    LightStatusBarIcons()
    TopAppBar(
        title = {
            Column {
                Text(state.start?.let { "Hallo, ${it.firstName}" } ?: "Dienstplan", fontWeight = FontWeight.SemiBold)
                state.start?.let { Text(it.organization, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium) }
            }
        },
        actions = {
            Box {
                IconButton({ menu = true }) { Icon(painterResource(R.drawable.ic_more), "Menü") }
                DropdownMenu(menu, { menu = false }) {
                    val item: @Composable (String, () -> Unit) -> Unit = { text, action -> DropdownMenuItem({ Text(text) }, { menu = false; action() }, enabled = UiState.PUSH !in state.busy) }
                    when (state.push) {
                        PushStatus.UNAVAILABLE -> Unit
                        PushStatus.OFF -> item("Benachrichtigungen einschalten", actions.enablePush)
                        PushStatus.ON -> item("Benachrichtigungen ausschalten", actions.disablePush)
                        PushStatus.BLOCKED -> item("Benachrichtigungen erlauben", actions.openPushSettings)
                    }
                    item("Abmelden") { leaving = true }
                }
            }
        },
        colors = TopAppBarDefaults.topAppBarColors(
            containerColor = barColor(), scrolledContainerColor = barColor(),
            titleContentColor = Color.White, actionIconContentColor = Color.White,
        ),
    )
}

@Composable
private fun BottomBar(state: UiState.SignedIn, now: LocalDateTime, show: (Tab) -> Unit) {
    val offers = state.start?.openOffers(now)?.size ?: 0
    NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
        NavigationBarItem(
            state.tab == Tab.SHIFTS, { show(Tab.SHIFTS) },
            {
                BadgedBox({ if (offers > 0) Badge(containerColor = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary) { Text("$offers", Modifier.semantics { contentDescription = if (offers == 1) "1 Anfrage" else "$offers Anfragen" }) } }) { Icon(painterResource(R.drawable.ic_shifts), null) }
            },
            label = { TabLabel("Schichten") },
        )
        NavigationBarItem(
            state.tab == Tab.CLOCK, { show(Tab.CLOCK) },
            { BadgedBox({ if (state.start?.clock != null) Badge(containerColor = MaterialTheme.colorScheme.tertiary) }) { Icon(painterResource(R.drawable.ic_clock), null) } },
            label = { TabLabel(if (state.start?.hours != null) "Stunden" else "Stempeln") },
        )
        NavigationBarItem(state.tab == Tab.ABSENCES, { show(Tab.ABSENCES) }, { Icon(painterResource(R.drawable.ic_absence), null) }, label = { TabLabel("Abwesenheit") })
    }
}

/** Beschriftung eines Reiters. Bei sehr grosser Schrift waechst sie nur begrenzt mit, sonst wuerde "Abwesenheit" abgeschnitten. */
@Composable
private fun TabLabel(text: String) {
    val size = MaterialTheme.typography.labelMedium.fontSize
    Text(text, maxLines = 1, softWrap = false, fontSize = size * (MAX_TAB_SCALE / LocalDensity.current.fontScale).coerceAtMost(1f))
}

private const val MAX_TAB_SCALE = 1.3f
