package de.apothekendienstplan.app.ui

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import de.apothekendienstplan.app.UiState
import de.apothekendienstplan.app.data.Clock
import de.apothekendienstplan.app.data.Stamp
import kotlinx.coroutines.delay
import java.time.LocalDate

@Composable
fun ClockTab(state: UiState.SignedIn, actions: Actions, today: LocalDate, wallClock: () -> Long, inner: PaddingValues) {
    var stopping by remember { mutableStateOf(false) }
    if (stopping) Ask("Ausstempeln?", "Danach lässt sich die Zeit nur noch im Browser über einen Korrekturantrag ändern.", "Ausstempeln", { stopping = false }) { actions.stamp(Stamp.STOP) }
    TabList(inner) {
        state.problem?.let { item("problem") { Problem(it, state.loading, state.loadedAt.takeIf { state.start != null }, actions.refresh) } }
        val hours = state.start?.hours
        if (hours != null) balanceItem(hours, actions)
        if (state.start != null) item("uhr") {
            Panel {
                val clock = state.start.clock
                val busy = UiState.CLOCK in state.busy
                if (clock == null) {
                    Text("Du bist nicht eingestempelt", style = MaterialTheme.typography.titleMedium)
                    Detail(if (hours == null) "Zum Stempeln braucht das Handy Internet. Es zählt die Uhrzeit des Servers." else "Gestempelte Zeiten zählen hier nicht für das Stundenkonto, dort gilt der Dienstplan.")
                    Big(if (busy) "Einen Moment …" else "Einstempeln", !busy) { actions.stamp(Stamp.START) }
                } else {
                    Running(clock, state.loadedAt, today, wallClock)
                    Big(if (busy) "Einen Moment …" else if (clock.paused) "Pause beenden" else "Pause beginnen", !busy) { actions.stamp(if (clock.paused) Stamp.RESUME else Stamp.PAUSE) }
                    OutlinedButton({ stopping = true }, Modifier.fillMaxWidth().padding(top = 4.dp).heightIn(min = 56.dp), enabled = !busy, shape = MaterialTheme.shapes.small) { Text("Ausstempeln", style = MaterialTheme.typography.titleMedium) }
                }
            }
        }
        if (hours != null) entryItems(hours, state.busy, actions, today)
    }
}

@Composable
private fun Big(text: String, enabled: Boolean, onClick: () -> Unit) =
    Button(onClick, Modifier.fillMaxWidth().padding(top = 12.dp).heightIn(min = 56.dp), enabled = enabled, shape = MaterialTheme.shapes.small) { Text(text, style = MaterialTheme.typography.titleMedium) }

@Composable
private fun Running(clock: Clock, loadedAt: Long, today: LocalDate, wallClock: () -> Long) {
    var now by remember(clock, loadedAt) { mutableLongStateOf(wallClock()) }
    LaunchedEffect(clock, loadedAt) {
        while (true) {
            delay(5_000)
            now = wallClock()
        }
    }
    val since = (now - loadedAt) / 1000
    Text(if (clock.paused) "In der Pause" else "Eingestempelt", color = if (clock.paused) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.tertiary, style = MaterialTheme.typography.titleMedium)
    Text(duration(clock.worked(since)), style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.SemiBold)
    Detail("Seit ${clock.from} Uhr" + (if (clock.day == today) "" else " am " + spanLabel(clock.day, clock.day)) + " · Pause " + duration(clock.pause(since)))
    if (clock.day < today) Text("Die Uhr läuft seit einem früheren Tag. Ausstempeln vergessen? Dann jetzt ausstempeln und die Zeit im Browser korrigieren lassen.", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
}
