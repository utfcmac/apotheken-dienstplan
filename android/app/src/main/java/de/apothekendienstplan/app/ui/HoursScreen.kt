package de.apothekendienstplan.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import de.apothekendienstplan.app.HoursForm
import de.apothekendienstplan.app.data.HourEntry
import de.apothekendienstplan.app.data.Hours
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.math.abs

/** 90 wird zu „+1:30 Std.“. */
fun signedDuration(minutes: Int): String =
    (if (minutes < 0) "−" else if (minutes > 0) "+" else "") + "${abs(minutes) / 60}:${(abs(minutes) % 60).toString().padStart(2, '0')} Std."

/** Stundenkonto; Teil der Ansicht mit der Stempeluhr. */
fun LazyListScope.balanceItem(hours: Hours, actions: Actions) {
    item("stundenkonto") {
        Panel {
            Detail("Stundenkonto")
            Text(hours.balanceMinutes?.let(::signedDuration) ?: "–", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold)
            hours.until?.let { Detail("Stand " + LocalDate.parse(it).let { day -> spanLabel(day, day) }) }
            Button(actions.openHours, Modifier.padding(top = 8.dp).heightIn(min = 52.dp), shape = MaterialTheme.shapes.small) { Text("Stundenabweichung melden") }
        }
    }
}

/** Eigene Meldungen, unter der Stempeluhr, damit diese auch bei vielen Meldungen sichtbar bleibt. */
fun LazyListScope.entryItems(hours: Hours, busy: Set<String>, actions: Actions, today: LocalDate) {
    items(hours.entries, { "stunden-" + it.id }) { entry -> EntryCard(entry, entry.id in busy, today) { actions.withdrawHours(entry.id) } }
}

@Composable
private fun EntryCard(entry: HourEntry, busy: Boolean, today: LocalDate, onWithdraw: () -> Unit) {
    var asking by remember { mutableStateOf(false) }
    if (asking) Ask("Meldung zurückziehen?", signedDuration(entry.minutes) + " am " + spanLabel(entry.day, entry.day), "Zurückziehen", { asking = false }, onWithdraw)
    Panel {
        Text(signedDuration(entry.minutes), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Text(spanLabel(entry.day, entry.day))
        Detail(entry.reason)
        // Das Konto rechnet bis gestern, sonst wirkte eine Genehmigung fuer heute wirkungslos.
        if (entry.status == "APPROVED" && entry.day == today) Detail("Zählt ab morgen für das Stundenkonto.")
        Row(verticalAlignment = Alignment.CenterVertically) {
            Decision(entry.status, Modifier.weight(1f))
            if (entry.status == "PENDING") TextButton({ asking = true }, enabled = !busy) { Text("Zurückziehen") }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HoursFormTab(form: HoursForm, actions: Actions, today: LocalDate, inner: PaddingValues, firstDay: LocalDate? = null) {
    var longer by rememberSaveable { mutableStateOf(true) }
    var date by rememberSaveable { mutableStateOf(today.toString()) }
    var hours by rememberSaveable { mutableStateOf("") }
    var minutes by rememberSaveable { mutableStateOf("") }
    var reason by rememberSaveable { mutableStateOf("") }
    var picking by rememberSaveable { mutableStateOf(false) }
    val day = LocalDate.parse(date)
    val total = (hours.toIntOrNull() ?: 0) * 60 + (minutes.toIntOrNull() ?: 0)
    val tooMany = (minutes.toIntOrNull() ?: 0) > 59
    /** Warum sich noch nichts senden laesst. */
    val missing = when {
        firstDay != null && day < firstDay -> "Das Stundenkonto beginnt erst am ${spanLabel(firstDay, firstDay)}."
        tooMany -> "Bitte höchstens 59 Minuten eintragen."
        total == 0 -> "Bitte Stunden oder Minuten eintragen."
        total > 24 * 60 -> "Pro Tag sind höchstens 24 Stunden möglich."
        reason.trim().length < 3 -> "Bitte einen Grund mit mindestens 3 Zeichen eintragen."
        else -> null
    }

    if (picking) {
        val picker = rememberDatePickerState(
            day.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
            selectableDates = object : SelectableDates {
                override fun isSelectableDate(utcTimeMillis: Long) = utcTimeMillis.day().let { it <= today && (firstDay == null || it >= firstDay) }
                override fun isSelectableYear(year: Int) = year <= today.year && (firstDay == null || year >= firstDay.year)
            },
        )
        DatePickerDialog(
            onDismissRequest = { picking = false },
            confirmButton = {
                TextButton({
                    picker.selectedDateMillis?.let { date = it.day().toString() }
                    picking = false
                }, enabled = picker.selectedDateMillis != null) { Text("Übernehmen") }
            },
            dismissButton = { TextButton({ picking = false }) { Text("Abbrechen") } },
        ) { DatePicker(picker, showModeToggle = false) }
    }

    Column(
        Modifier.fillMaxSize().padding(bottom = inner.calculateBottomPadding()).consumeWindowInsets(PaddingValues(bottom = inner.calculateBottomPadding())).imePadding().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("Stundenabweichung melden", Wide, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        FlowRow(Wide, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(longer, { longer = true }, { Text("Länger gearbeitet") }, enabled = !form.sending)
            FilterChip(!longer, { longer = false }, { Text("Kürzer gearbeitet") }, enabled = !form.sending)
        }
        OutlinedButton({ picking = true }, Wide.heightIn(min = 52.dp), enabled = !form.sending, shape = MaterialTheme.shapes.small) { Text(dayLabel(day, today)) }
        Row(Wide, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val number = KeyboardOptions(keyboardType = KeyboardType.Number)
            OutlinedTextField(hours, { hours = it.filter(Char::isDigit).take(2) }, Modifier.weight(1f), enabled = !form.sending, singleLine = true, label = { Text("Stunden") }, keyboardOptions = number)
            OutlinedTextField(minutes, { minutes = it.filter(Char::isDigit).take(2) }, Modifier.weight(1f), enabled = !form.sending, singleLine = true, label = { Text("Minuten") }, keyboardOptions = number, isError = tooMany, supportingText = if (tooMany) { { Text("Höchstens 59") } } else null)
        }
        OutlinedTextField(reason, { reason = it.take(500) }, Wide, enabled = !form.sending, label = { Text("Grund") })
        Detail("Zählt für das Stundenkonto, sobald die Leitung zustimmt.")
        missing?.let { Text(it, Wide, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold) }
        form.problem?.let { Problem(it, false, onRefresh = null) }
        Row(Wide, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(actions.closeHours, Modifier.heightIn(min = 52.dp), enabled = !form.sending) { Text("Abbrechen") }
            Button({ actions.sendHours(day, if (longer) total else -total, reason) }, Modifier.weight(1f).heightIn(min = 52.dp), enabled = missing == null && !form.sending, shape = MaterialTheme.shapes.small) {
                Text(if (form.sending) "Wird gesendet …" else "Meldung senden")
            }
        }
    }
}

private fun Long.day(): LocalDate = Instant.ofEpochMilli(this).atZone(ZoneOffset.UTC).toLocalDate()
