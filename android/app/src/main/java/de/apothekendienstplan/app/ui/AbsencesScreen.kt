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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DateRangePicker
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDateRangePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import de.apothekendienstplan.app.AbsenceForm
import de.apothekendienstplan.app.UiState
import de.apothekendienstplan.app.data.Absence
import de.apothekendienstplan.app.data.Impact
import de.apothekendienstplan.app.data.VacationYear
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

@Composable
fun AbsencesTab(state: UiState.SignedIn, actions: Actions, today: LocalDate, inner: PaddingValues) {
    val data = state.absences
    TabList(inner) {
        state.absencesProblem?.let { item("problem") { Problem(it, state.loading, state.absencesLoadedAt.takeIf { data != null }, actions.refresh) } }
        if (data != null) {
            // Naechstes Jahr erst zeigen, wenn dort schon etwas geplant ist.
            items(data.vacation.filterIndexed { i, v -> i == 0 || v.taken + v.requested > 0 }, { "konto-" + it.year }) { Account(it) }
            item("neu") {
                Button(actions.openForm, Wide.heightIn(min = 52.dp), enabled = data.categories.isNotEmpty() && !state.start?.userId.isNullOrEmpty(), shape = MaterialTheme.shapes.small) { Text("Abwesenheit melden") }
            }
            val (coming, past) = data.absences.partition { it.last >= today }
            if (coming.isEmpty()) item("leer") { Empty("Nichts eingetragen", "Urlaub, Krankmeldungen und andere Abwesenheiten erscheinen hier.") }
            else item("kommend") { Heading("Aktuell und geplant") }
            items(coming, { it.id }) { AbsenceCard(it, it.id in state.busy) { actions.withdraw(it.id) } }
            if (past.isNotEmpty()) item("vergangen") { Heading("Dieses Jahr vorbei") }
            items(past.reversed(), { it.id }) { AbsenceCard(it, it.id in state.busy) { actions.withdraw(it.id) } }
        }
    }
}

@Composable
private fun Account(year: VacationYear) = Panel {
    Detail("Resturlaub ${year.year}")
    Text(days(year.remaining), style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.SemiBold, color = if (year.remaining < 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
    Detail("${days(year.taken.toDouble())} von ${days(year.total, dative = true)} genehmigt" + if (year.requested > 0) " · ${days(year.requested.toDouble())} beantragt" else "")
}

@Composable
private fun AbsenceCard(absence: Absence, busy: Boolean, onWithdraw: () -> Unit) {
    var asking by remember { mutableStateOf(false) }
    if (asking) Ask("Eintrag zurückziehen?", absence.category + ", " + spanLabel(absence.first, absence.last), "Zurückziehen", { asking = false }, onWithdraw)
    Panel {
        Text(spanLabel(absence.first, absence.last), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Text(absence.category)
        absence.note?.ifBlank { null }?.let { Detail(it) }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Decision(absence.status, Modifier.weight(1f))
            if (absence.status == "PENDING") TextButton({ asking = true }, enabled = !busy) { Text("Zurückziehen") }
        }
    }
}

private fun LocalDate.millis() = atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
private fun Long.date(): LocalDate = Instant.ofEpochMilli(this).atZone(ZoneOffset.UTC).toLocalDate()

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AbsenceFormTab(state: UiState.SignedIn, form: AbsenceForm, actions: Actions, inner: PaddingValues, initial: Pair<LocalDate, LocalDate>? = null) {
    val categories = state.absences?.categories.orEmpty()
    var category by rememberSaveable { mutableStateOf(categories.firstOrNull()?.id.orEmpty()) }
    // Als Text, damit die Auswahl ein Drehen des Handys uebersteht.
    var from by rememberSaveable { mutableStateOf(initial?.first?.toString()) }
    var to by rememberSaveable { mutableStateOf(initial?.second?.toString()) }
    var note by rememberSaveable { mutableStateOf("") }
    var picking by rememberSaveable { mutableStateOf(false) }
    val first = from?.let(LocalDate::parse)
    val last = to?.let(LocalDate::parse)
    LaunchedEffect(from, to, category) { actions.checkForm(first, last, category) }

    if (picking) {
        val range = rememberDateRangePickerState(first?.millis(), last?.millis())
        DatePickerDialog(
            onDismissRequest = { picking = false },
            confirmButton = {
                TextButton({
                    // Nur ein Tag angetippt: ein einzelner freier Tag.
                    from = range.selectedStartDateMillis?.date()?.toString()
                    to = (range.selectedEndDateMillis ?: range.selectedStartDateMillis)?.date()?.toString()
                    picking = false
                }, enabled = range.selectedStartDateMillis != null) { Text("Übernehmen") }
            },
            dismissButton = { TextButton({ picking = false }) { Text("Abbrechen") } },
        ) {
            DateRangePicker(range, Modifier.weight(1f), title = { Text("Ersten und letzten Tag antippen", Modifier.padding(start = 24.dp, top = 20.dp)) }, showModeToggle = false)
        }
    }

    Column(
        Modifier.fillMaxSize().padding(bottom = inner.calculateBottomPadding()).consumeWindowInsets(PaddingValues(bottom = inner.calculateBottomPadding())).imePadding().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("Abwesenheit melden", Wide, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        FlowRow(Wide, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            categories.forEach { FilterChip(it.id == category, { category = it.id }, { Text(it.name) }, enabled = !form.sending) }
        }
        OutlinedButton({ picking = true }, Wide.heightIn(min = 52.dp), enabled = !form.sending, shape = MaterialTheme.shapes.small) {
            Text(if (first != null && last != null) spanLabel(first, last) else "Zeitraum wählen")
        }
        OutlinedTextField(note, { note = it.take(2000) }, Wide, enabled = !form.sending, label = { Text("Anmerkung (freiwillig)") })
        form.impact?.let { ImpactPanel(it) }
        form.problem?.let { Problem(it, false, onRefresh = null) }
        Row(Wide, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(actions.closeForm, Modifier.heightIn(min = 52.dp), enabled = !form.sending) { Text("Abbrechen") }
            Button({ actions.sendForm(first!!, last!!, category, note) }, Modifier.weight(1f).heightIn(min = 52.dp), enabled = first != null && last != null && category.isNotEmpty() && !form.sending, shape = MaterialTheme.shapes.small) {
                Text(if (form.sending) "Wird gesendet …" else "An die Leitung senden")
            }
        }
    }
}

@Composable
private fun ImpactPanel(impact: Impact) {
    if (impact.blocked.isEmpty() && impact.vacation.isNullOrEmpty() && impact.overlaps.isEmpty()) return
    Panel {
        impact.overlaps.forEach {
            Text("Überschneidet sich mit „${it.name}“ (${spanLabel(LocalDate.parse(it.from), LocalDate.parse(it.to))}, ${if (it.pending) "beantragt" else "genehmigt"})." + (it.note?.let { note -> " $note" } ?: ""))
        }
        impact.vacation.orEmpty().forEach {
            Text("${days(it.days.toDouble())} Urlaub" + if (impact.vacation!!.size > 1) " in ${it.year}" else "")
            Text("Danach bleiben ${days(it.after)} für ${it.year}.", style = MaterialTheme.typography.bodyMedium, color = if (it.after < 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
        }
        impact.blocked.forEach {
            Text("In dieser Zeit gilt die Urlaubssperre „${it.name}“ (${spanLabel(LocalDate.parse(it.from), LocalDate.parse(it.to))}). Senden kannst du trotzdem.", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
        }
    }
}
