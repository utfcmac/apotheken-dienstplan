package de.apothekendienstplan.app.ui

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import de.apothekendienstplan.app.UiState
import de.apothekendienstplan.app.data.BERLIN
import de.apothekendienstplan.app.data.Shift
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.IsoFields
import java.util.Locale

private val LONG_DAY = DateTimeFormatter.ofPattern("EEEE, d. MMMM", Locale.GERMANY)
private val STAMP = DateTimeFormatter.ofPattern("dd.MM., HH:mm", Locale.GERMANY)

fun dayLabel(day: LocalDate, today: LocalDate): String = when (day) {
    today -> "Heute, " + day.format(LONG_DAY)
    today.plusDays(1) -> "Morgen, " + day.format(LONG_DAY)
    else -> day.format(LONG_DAY)
}

fun weekLabel(day: LocalDate, today: LocalDate): String {
    val week = { d: LocalDate -> d.get(IsoFields.WEEK_BASED_YEAR) to d.get(IsoFields.WEEK_OF_WEEK_BASED_YEAR) }
    return when (week(day)) {
        week(today) -> "Diese Woche"
        week(today.plusWeeks(1)) -> "Nächste Woche"
        else -> "KW " + week(day).second
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShiftsScreen(
    state: UiState.SignedIn,
    onRefresh: () -> Unit,
    onConfirm: (String) -> Unit,
    onLogout: () -> Unit,
    onNoticeShown: () -> Unit,
    now: LocalDateTime = LocalDateTime.now(BERLIN),
) {
    val snackbar = remember { SnackbarHostState() }
    var asking by remember { mutableStateOf(false) }
    LaunchedEffect(state.notice) {
        state.notice?.let {
            snackbar.showSnackbar(it)
            onNoticeShown()
        }
    }
    if (asking) {
        AlertDialog(
            onDismissRequest = { asking = false },
            title = { Text("Abmelden?") },
            text = { Text("Dein Plan wird von diesem Handy gelöscht.") },
            confirmButton = { TextButton({ asking = false; onLogout() }) { Text("Abmelden") } },
            dismissButton = { TextButton({ asking = false }) { Text("Abbrechen") } },
        )
    }
    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(state.start?.let { "Hallo, ${it.firstName}" } ?: "Dienstplan", fontWeight = FontWeight.SemiBold)
                        state.start?.let { Text(it.organization, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    }
                },
                actions = { TextButton({ asking = true }) { Text("Abmelden") } },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background, scrolledContainerColor = MaterialTheme.colorScheme.background),
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { inner ->
        PullToRefreshBox(state.loading, onRefresh, Modifier.fillMaxSize().padding(top = inner.calculateTopPadding())) {
            val shifts = state.start?.upcoming(now).orEmpty()
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, inner.calculateBottomPadding() + 24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                state.problem?.let { problem ->
                    item("problem") { Problem(problem, state.loadedAt, state.start != null, state.loading, onRefresh) }
                }
                if (state.start != null && shifts.isEmpty()) {
                    item("leer") {
                        Column(Modifier.fillMaxWidth().padding(vertical = 48.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Keine kommenden Schichten", style = MaterialTheme.typography.titleMedium)
                            Text("Sobald ein Plan veröffentlicht ist, steht er hier.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
                shifts.groupBy { weekLabel(it.day, now.toLocalDate()) }.forEach { (week, list) ->
                    item("woche-$week") {
                        Text(week, Modifier.widthIn(max = 600.dp).fillMaxWidth().padding(top = 8.dp).semantics { heading() }, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    items(list, { it.id }) { shift -> ShiftCard(shift, now.toLocalDate(), shift.id in state.confirming) { onConfirm(shift.id) } }
                }
            }
        }
    }
}

@Composable
private fun Problem(text: String, loadedAt: Long, hasPlan: Boolean, loading: Boolean, onRefresh: () -> Unit) {
    Surface(Modifier.widthIn(max = 600.dp).fillMaxWidth(), color = MaterialTheme.colorScheme.errorContainer, contentColor = MaterialTheme.colorScheme.onErrorContainer, shape = MaterialTheme.shapes.medium) {
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)) {
            Text(text)
            if (hasPlan) Text("Stand: " + Instant.ofEpochMilli(loadedAt).atZone(BERLIN).format(STAMP) + " Uhr. Neuere Änderungen fehlen hier.", style = MaterialTheme.typography.bodyMedium)
            TextButton(onRefresh, enabled = !loading) { Text("Erneut versuchen") }
        }
    }
}

@Composable
private fun ShiftCard(shift: Shift, today: LocalDate, confirming: Boolean, onConfirm: () -> Unit) {
    val context = LocalContext.current
    Surface(
        Modifier.widthIn(max = 600.dp).fillMaxWidth(), color = MaterialTheme.colorScheme.surfaceContainerLow, shape = MaterialTheme.shapes.large,
        border = BorderStroke(1.dp, if (shift.day == today) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(dayLabel(shift.day, today), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(shift.from + "–" + shift.to + if (shift.endsNextDay) " am Folgetag" else "", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
            val what = listOfNotNull(if (shift.nightDuty) "Notdienst" else null, shift.title?.ifBlank { null }, shift.branch?.name).joinToString(" · ")
            if (what.isNotEmpty()) Text(what)
            shift.branch?.meetingPoint?.ifBlank { null }?.let { Detail("Treffpunkt: $it") }
            shift.notes?.ifBlank { null }?.let { Detail(it) }
            Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                if (shift.confirmed) Text("✓ Bestätigt", Modifier.weight(1f), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge)
                else Button(onConfirm, Modifier.heightIn(min = 48.dp), enabled = !confirming, shape = MaterialTheme.shapes.small) { Text(if (confirming) "Wird bestätigt …" else "Bestätigen") }
                shift.branch?.address?.ifBlank { null }?.let { address ->
                    TextButton({
                        try {
                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(address))))
                        } catch (_: ActivityNotFoundException) {
                            // Keine Karten-App installiert: der Knopf bleibt ohne Wirkung.
                        }
                    }) { Text("Karte") }
                }
            }
        }
    }
}

@Composable
private fun Detail(text: String) = Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
