package de.apothekendienstplan.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import de.apothekendienstplan.app.data.BERLIN
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.IsoFields
import java.util.Locale

private val LONG_DAY = DateTimeFormatter.ofPattern("EEEE, d. MMMM", Locale.GERMANY)
private val NUMERIC = DateTimeFormatter.ofPattern("dd.MM.yyyy", Locale.GERMANY)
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

fun spanLabel(from: LocalDate, to: LocalDate): String = if (from == to) from.format(NUMERIC) else from.format(NUMERIC) + " – " + to.format(NUMERIC)

fun duration(seconds: Long): String = "${seconds / 3600}:${(seconds / 60 % 60).toString().padStart(2, '0')} Std."

/** 12.0 wird zu 12, 12.5 zu 12,5. */
fun days(value: Double, dative: Boolean = false): String = (if (value % 1 == 0.0) value.toLong().toString() else value.toString().replace('.', ',')) + if (value == 1.0) " Tag" else if (dative) " Tagen" else " Tage"

val Wide = Modifier.widthIn(max = 600.dp).fillMaxWidth()

@Composable
fun TabList(bottom: PaddingValues, content: LazyListScope.() -> Unit) {
    val list = rememberLazyListState()
    // Die Liste haelt sonst die bisher erste Zeile fest, und oben eingefuegte Anfragen oder Hinweise blieben unsichtbar.
    // Wer schon gescrollt hat, behaelt seine Stelle.
    SideEffect {
        if (list.firstVisibleItemIndex == 0 && list.firstVisibleItemScrollOffset == 0 && !list.isScrollInProgress) list.requestScrollToItem(0)
    }
    LazyColumn(
        Modifier.fillMaxSize(), list, contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, bottom.calculateBottomPadding() + 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally, content = content,
    )
}

@Composable
fun Panel(border: Color = MaterialTheme.colorScheme.outlineVariant, content: @Composable ColumnScope.() -> Unit) = Surface(
    Wide, color = MaterialTheme.colorScheme.surfaceContainerLow, shape = MaterialTheme.shapes.large, border = BorderStroke(1.dp, border),
) { Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp), content = content) }

@Composable
fun Heading(text: String) = Text(text, Wide.padding(top = 8.dp).semantics { heading() }, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
fun Detail(text: String) = Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
fun Empty(title: String, text: String) = Column(Modifier.fillMaxWidth().padding(vertical = 48.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Text(title, style = MaterialTheme.typography.titleMedium)
    Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
}

/** Meldung ueber dem Inhalt. [stale]: Zeitpunkt des noch angezeigten, aelteren Standes. */
@Composable
fun Problem(text: String, loading: Boolean, stale: Long? = null, onRefresh: (() -> Unit)?) = Surface(Wide, color = MaterialTheme.colorScheme.errorContainer, contentColor = MaterialTheme.colorScheme.onErrorContainer, shape = MaterialTheme.shapes.medium) {
    Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = if (onRefresh == null) 14.dp else 4.dp)) {
        Text(text)
        if (stale != null) Text("Stand: " + Instant.ofEpochMilli(stale).atZone(BERLIN).format(STAMP) + " Uhr. Neuere Änderungen fehlen hier.", style = MaterialTheme.typography.bodyMedium)
        if (onRefresh != null) TextButton(onRefresh, enabled = !loading) { Text("Erneut versuchen") }
    }
}

@Composable
fun Ask(title: String, text: String, confirm: String, onDismiss: () -> Unit, onConfirm: () -> Unit) = AlertDialog(
    onDismissRequest = onDismiss,
    title = { Text(title) }, text = { Text(text) },
    confirmButton = { TextButton({ onDismiss(); onConfirm() }) { Text(confirm) } },
    dismissButton = { TextButton(onDismiss) { Text("Abbrechen") } },
)

/** Stand eines Antrags oder einer Meldung. */
@Composable
fun Decision(status: String, modifier: Modifier = Modifier) {
    val (text, color) = when (status) {
        "APPROVED" -> "✓ Genehmigt" to MaterialTheme.colorScheme.tertiary
        "DECLINED" -> "✕ Abgelehnt" to MaterialTheme.colorScheme.error
        else -> "Wartet auf Entscheidung" to MaterialTheme.colorScheme.onSurfaceVariant
    }
    Text(text, modifier, color = color, style = MaterialTheme.typography.labelLarge)
}
