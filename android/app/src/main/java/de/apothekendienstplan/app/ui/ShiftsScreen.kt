package de.apothekendienstplan.app.ui

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import de.apothekendienstplan.app.UiState
import de.apothekendienstplan.app.data.Offer
import de.apothekendienstplan.app.data.Shift
import java.time.LocalDate
import java.time.LocalDateTime

@Composable
fun ShiftsTab(state: UiState.SignedIn, actions: Actions, now: LocalDateTime, inner: PaddingValues) {
    val shifts = state.start?.upcoming(now).orEmpty()
    val offers = state.start?.openOffers(now).orEmpty()
    val today = now.toLocalDate()
    TabList(inner) {
        state.problem?.let { problem ->
            item("problem") { Problem(problem, state.loading, state.loadedAt.takeIf { state.start != null }, actions.refresh) }
        }
        if (state.offerPush) item("push") { PushQuestion(UiState.PUSH in state.busy, actions) }
        items(offers, { "anfrage-" + it.id }) { offer -> OfferCard(offer, today, offer.id in state.busy) { actions.answer(offer.id, it) } }
        if (state.start != null && shifts.isEmpty()) item("leer") { Empty("Keine kommenden Schichten", "Sobald ein Plan veröffentlicht ist, steht er hier.") }
        shifts.groupBy { weekLabel(it.day, today) }.forEach { (week, list) ->
            item("woche-$week") { Heading(week) }
            items(list, { it.id }) { shift -> ShiftCard(shift, now, shift.id in state.busy, UiState.swap(shift.id) in state.busy, actions) }
        }
    }
}

@Composable
private fun PushQuestion(busy: Boolean, actions: Actions) = Panel {
    Text("Benachrichtigungen einschalten?", style = MaterialTheme.typography.titleMedium)
    Detail("Du erfährst sofort von neuen Schichten, Anfragen zum Einspringen und Entscheidungen zu deinen Anträgen.")
    FlowRow(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(actions.enablePush, Modifier.heightIn(min = 48.dp), enabled = !busy, shape = MaterialTheme.shapes.small) { Text(if (busy) "Einen Moment …" else "Einschalten") }
        TextButton(actions.postponePush, enabled = !busy) { Text("Nicht jetzt") }
    }
}

private fun what(nightDuty: Boolean, title: String?, branch: String?) = listOfNotNull(if (nightDuty) "Notdienst" else null, title?.ifBlank { null }, branch).joinToString(" · ")

@Composable
private fun Times(from: String, to: String, endsNextDay: Boolean) = Text("$from–$to" + if (endsNextDay) " am Folgetag" else "", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)

@Composable
private fun OfferCard(offer: Offer, today: LocalDate, busy: Boolean, onAnswer: (Boolean) -> Unit) {
    var asking by remember { mutableStateOf<Boolean?>(null) }
    asking?.let { accept ->
        Ask(
            if (accept) "Schicht übernehmen?" else "Absagen?",
            if (accept) listOfNotNull(offer.hint, "Du wirst sofort eingeteilt, und die Schicht gilt als bestätigt.").joinToString(" ") else "Du wirst für diese Schicht dann nicht noch einmal gefragt.",
            if (accept) "Übernehmen" else "Absagen", { asking = null },
        ) { onAnswer(accept) }
    }
    Panel(MaterialTheme.colorScheme.primary) {
        Text("Kannst du einspringen?", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Detail(dayLabel(offer.day, today))
        Times(offer.from, offer.to, offer.endsNextDay)
        what(offer.nightDuty, offer.title, offer.branch?.name).ifEmpty { null }?.let { Text(it) }
        offer.hint?.let { Text(it, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium) }
        Detail("Die erste Zusage gilt.")
        FlowRow(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button({ asking = true }, Modifier.heightIn(min = 48.dp), enabled = !busy, shape = MaterialTheme.shapes.small) { Text(if (busy) "Wird gesendet …" else "Ja, ich kann") }
            OutlinedButton({ asking = false }, Modifier.heightIn(min = 48.dp), enabled = !busy, shape = MaterialTheme.shapes.small) { Text("Nein") }
        }
    }
}

@Composable
private fun ShiftCard(shift: Shift, now: LocalDateTime, confirming: Boolean, swapping: Boolean, actions: Actions) {
    val context = LocalContext.current
    val today = now.toLocalDate()
    Panel(if (shift.day == today) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant) {
        Detail(dayLabel(shift.day, today))
        Times(shift.from, shift.to, shift.endsNextDay)
        what(shift.nightDuty, shift.title, shift.branch?.name).ifEmpty { null }?.let { Text(it) }
        shift.branch?.meetingPoint?.ifBlank { null }?.let { Detail("Treffpunkt: $it") }
        shift.notes?.ifBlank { null }?.let { Detail(it) }
        Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (shift.unavailable) Text("Abwesend – die Leitung sucht Ersatz", Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelLarge)
            else if (shift.confirmed) Text("✓ Bestätigt", Modifier.weight(1f), color = MaterialTheme.colorScheme.tertiary, style = MaterialTheme.typography.labelLarge)
            else Button({ actions.confirm(shift.id) }, Modifier.heightIn(min = 48.dp), enabled = !confirming, shape = MaterialTheme.shapes.small) { Text(if (confirming) "Wird bestätigt …" else "Bestätigen") }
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
        if (shift.swap != null || !shift.unavailable && shift.start.isAfter(now)) SwapLine(shift, swapping, actions)
    }
}

/** Eigene Schicht zum Tausch anbieten oder das Angebot zurueckziehen. */
@Composable
private fun SwapLine(shift: Shift, busy: Boolean, actions: Actions) {
    var asking by remember { mutableStateOf(false) }
    if (asking) Ask(
        "Zum Tausch anbieten?", "Wer die Schicht übernehmen kann, bekommt eine Nachricht. Die Schicht bleibt deine, bis jemand übernimmt und die Leitung zustimmt.",
        "Anbieten", { asking = false },
    ) { actions.offerSwap(shift.id) }
    val swap = shift.swap
    if (swap == null) TextButton({ asking = true }, enabled = !busy) { Text(if (busy) "Wird gesendet …" else "Zum Tausch anbieten") }
    else FlowRow(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) {
        Detail(if (swap.taken) "Übernahme gefunden, die Leitung entscheidet noch" else "Zum Tausch angeboten")
        TextButton({ actions.withdrawSwap(shift.id) }, enabled = !busy) { Text(if (busy) "Wird gesendet …" else "Zurückziehen") }
    }
}
