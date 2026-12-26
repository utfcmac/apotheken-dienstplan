package de.apothekendienstplan.app

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import de.apothekendienstplan.app.data.Absences
import de.apothekendienstplan.app.data.AppJson
import de.apothekendienstplan.app.data.Cached
import de.apothekendienstplan.app.data.CachedAbsences
import de.apothekendienstplan.app.data.Impact
import de.apothekendienstplan.app.data.NewsItem
import de.apothekendienstplan.app.data.Server
import de.apothekendienstplan.app.data.ServerException
import de.apothekendienstplan.app.data.Session
import de.apothekendienstplan.app.data.Stamp
import de.apothekendienstplan.app.data.Start
import de.apothekendienstplan.app.data.Vault
import de.apothekendienstplan.app.data.explain
import de.apothekendienstplan.app.data.isInLocalNetwork
import de.apothekendienstplan.app.data.load
import de.apothekendienstplan.app.data.serverAddress
import de.apothekendienstplan.app.push.PushGate
import de.apothekendienstplan.app.push.PushSetup
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.security.SecureRandom
import java.time.LocalDate
import java.util.Base64

enum class Tab { SHIFTS, CLOCK, ABSENCES }

/** Benachrichtigungen auf diesem Handy. */
enum class PushStatus { UNAVAILABLE, OFF, ON, BLOCKED }

/** Offenes Formular fuer einen Antrag. */
data class AbsenceForm(val impact: Impact? = null, val sending: Boolean = false, val problem: String? = null)

/** Offenes Formular fuer Ueber- oder Minusstunden. */
data class HoursForm(val sending: Boolean = false, val problem: String? = null)

sealed interface UiState {
    data object Opening : UiState

    data class SignedOut(val server: String = "", val busy: Boolean = false, val message: String? = null) : UiState

    data class SignedIn(
        val start: Start? = null,
        val loadedAt: Long = 0,
        val loading: Boolean = false,
        /** Warum der angezeigte Plan nicht frisch ist. */
        val problem: String? = null,
        val tab: Tab = Tab.SHIFTS,
        /** Laufende Aktionen: Kennung der Schicht, der Anfrage oder des Antrags, [swap], [CLOCK] oder [PUSH]. */
        val busy: Set<String> = emptySet(),
        val absences: Absences? = null,
        val absencesLoadedAt: Long = 0,
        val absencesProblem: String? = null,
        val form: AbsenceForm? = null,
        val hoursForm: HoursForm? = null,
        val push: PushStatus = PushStatus.UNAVAILABLE,
        /** Einmal von selbst nach Benachrichtigungen fragen. */
        val offerPush: Boolean = false,
        /** Einmaliger Hinweis am unteren Rand. */
        val notice: String? = null,
        /** Einmaliger Hinweis auf eine neue Nachricht, z. B. eine Entscheidung der Leitung. */
        val news: String? = null,
    ) : UiState

    companion object {
        const val CLOCK = "stempeln"
        const val PUSH = "push"
        /** Eigene Kennung, damit nicht der Knopf zum Bestaetigen mitlaeuft. */
        fun swap(shiftId: String) = "tausch-$shiftId"
    }
}

class MainViewModel(
    private val server: Server,
    private val vault: Vault,
    private val push: PushGate,
    private val allowHttp: Boolean,
    private val io: CoroutineDispatcher = Dispatchers.IO,
    private val clock: () -> Long = System::currentTimeMillis,
    /** Pause vor einer weiteren Probenachricht. */
    private val probeWait: Long = 4_000,
) : ViewModel() {
    private val mutable = MutableStateFlow<UiState>(UiState.Opening)
    val state: StateFlow<UiState> = mutable.asStateFlow()
    val serverAddress: String? get() = session?.server
    private var session: Session? = null
    private var loading: Job? = null
    private var loadingAbsences: Job? = null
    private var checking: Job? = null
    /** Aus einer Benachrichtigung geoeffnet, bevor die Anmeldung geladen war. */
    private var wanted = Tab.SHIFTS
    /** Was der Hinweis am unteren Rand gerade nennt. */
    private var announced = emptyList<NewsItem>()
    /** Titel und Text der angetippten Benachrichtigung, bis zum naechsten Laden. */
    private var read: Pair<String, String>? = null
    /** Je App-Start einmal: Der Server kann die Kennung vergessen haben. */
    private var pushRenewed = false

    init {
        viewModelScope.launch {
            val (saved, cached, away) = withContext(io) { Triple(vault.load<Session>(Vault.SESSION), vault.load<Cached>(Vault.PLAN), vault.load<CachedAbsences>(Vault.ABSENCES)) }
            session = saved
            if (saved == null) mutable.value = UiState.SignedOut()
            else {
                mutable.value = UiState.SignedIn(cached?.start, cached?.loadedAt ?: 0, tab = wanted, absences = away?.absences, absencesLoadedAt = away?.loadedAt ?: 0)
                refresh()
                if (wanted == Tab.ABSENCES) loadAbsences()
            }
        }
    }

    /** Muss vor der Anmeldung nach dem Zugriff auf das eigene Netz gefragt werden? */
    suspend fun needsLocalNetwork(address: String): Boolean {
        val target = serverAddress(address, allowHttp) ?: return false
        return withContext(io) { isInLocalNetwork(target) }
    }

    fun localNetworkDenied(address: String) {
        mutable.update {
            if (it is UiState.SignedOut) UiState.SignedOut(address, message = "Dieser Dienstplan steht im eigenen Netz. Bitte erlaube der App in den Android-Einstellungen den Zugriff auf Geräte in der Nähe.") else it
        }
    }

    fun login(address: String, email: String, password: String) {
        val current = mutable.value as? UiState.SignedOut ?: return
        if (current.busy) return
        val target = serverAddress(address, allowHttp)
        if (target == null) {
            mutable.value = UiState.SignedOut(address, message = if (address.trim().startsWith("http://")) "Die Adresse muss mit https:// beginnen." else "Bitte die Adresse des Dienstplans prüfen.")
            return
        }
        if (email.isBlank() || password.isEmpty()) {
            mutable.value = UiState.SignedOut(address, message = "Bitte E-Mail und Passwort eingeben.")
            return
        }
        mutable.value = UiState.SignedOut(address, busy = true)
        viewModelScope.launch {
            try {
                val created = server.login(target, email, password)
                withContext(io) { vault.write(Vault.SESSION, AppJson.encodeToString(created)) }
                session = created
                pushRenewed = false
                // Hinweise der vorigen Person gehen die neue nichts an.
                announced = emptyList()
                read = null
                mutable.value = UiState.SignedIn()
                refresh()
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                mutable.value = UiState.SignedOut(address, message = explain(error))
            }
        }
    }

    fun show(tab: Tab) {
        wanted = tab
        signedIn { it.copy(tab = tab, form = null, hoursForm = null) }
        if (tab == Tab.ABSENCES) loadAbsences()
    }

    fun refresh() = load(again = false)

    /** Im Hintergrund nach Neuem sehen, solange die App offen ist. Stoert weder Anzeige noch laufende Aktionen. */
    fun lookForNews() {
        val current = mutable.value as? UiState.SignedIn ?: return
        if (current.busy.isEmpty() && loading?.isActive != true) load(again = false, quiet = true)
    }

    /**
     * Mit [again] auch dann, wenn gerade geladen wird: diese Antwort koennte schon ueberholt sein.
     * Mit [quiet] ohne Ladezeichen und ohne Fehlermeldung, der naechste Versuch kommt von selbst.
     */
    private fun load(again: Boolean, quiet: Boolean = false) {
        val active = session ?: return
        val current = mutable.value as? UiState.SignedIn ?: return
        if (current.tab == Tab.ABSENCES && !(quiet && loadingAbsences?.isActive == true)) loadAbsences(quiet)
        if (current.loading && !again) return
        loading?.cancel()
        if (!quiet) signedIn { it.copy(loading = true) }
        loading = viewModelScope.launch {
            try {
                val start = server.start(active)
                if (session !== active) return@launch
                val now = clock()
                val fresh = start.newsSince((mutable.value as? UiState.SignedIn)?.start).without(read)
                read = null
                if (fresh.isNotEmpty()) announced = fresh
                signedIn { it.copy(start = start, loadedAt = now, loading = false, problem = null, news = announce(announced)) }
                withContext(io) { vault.write(Vault.PLAN, AppJson.encodeToString(Cached(start, now))) }
                // Waehrenddessen abgemeldet: nichts zuruecklassen.
                if (session !== active) withContext(io) { vault.clear() } else checkPush(active, start)
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                if (session === active && !expired(error) && !quiet) signedIn { it.copy(loading = false, problem = explain(error)) }
            }
        }
    }

    /** Auch bei eingeschaltetem Push: ob der ankommt, weiss die App nicht. */
    private fun announce(items: List<NewsItem>): String? = items.firstOrNull()?.let { latest ->
        latest.title + "\n" + latest.text + when (items.size) { 1 -> ""; 2 -> "\n\nUnd 1 weitere Neuigkeit"; else -> "\n\nUnd ${items.size - 1} weitere Neuigkeiten" }
    }

    /** Wer eine Benachrichtigung antippt, kennt sie schon und braucht den Hinweis dazu nicht mehr. */
    fun alreadyRead(title: String, text: String) {
        val rest = announced.without(title to text)
        if (rest.size == announced.size) read = title to text // noch nicht geladen
        else {
            announced = rest
            signedIn { it.copy(news = announce(rest)) }
        }
    }

    /** Nur eine: Kam dasselbe zweimal, ist die andere noch neu. */
    private fun List<NewsItem>.without(read: Pair<String, String>?): List<NewsItem> {
        val known = lastOrNull { it.title to it.text == read } ?: return this
        return filter { it.id != known.id }
    }

    fun newsShown() {
        announced = emptyList()
        signedIn { it.copy(news = null) }
    }

    /**
     * Eine Aktion am Server mit Anzeige am betroffenen Knopf. Nach einem Fehler
     * wird immer neu geladen: Bei Funkloechern kann die Aktion angekommen sein,
     * obwohl die Antwort fehlt.
     */
    private fun act(key: String, notice: String?, reload: Boolean, done: (UiState.SignedIn) -> UiState.SignedIn = { it }, work: suspend (Session) -> Unit) {
        val active = session ?: return
        val current = mutable.value as? UiState.SignedIn ?: return
        if (key in current.busy) return
        // Eine Antwort von vor der Aktion wuerde deren Ergebnis wieder ueberschreiben.
        if (!current.loading) loading?.cancel()
        signedIn { it.copy(busy = it.busy + key) }
        viewModelScope.launch {
            try {
                work(active)
                if (session !== active) return@launch
                signedIn { state -> done(state).let { it.copy(busy = it.busy - key, notice = notice ?: it.notice) } }
                keepPlan(active)
                if (reload) load(again = true)
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                if (session !== active || expired(error)) return@launch
                signedIn { it.copy(busy = it.busy - key, notice = explain(error)) }
                load(again = true)
            }
        }
    }

    /** Den geaenderten Plan gleich sichern: Ohne Netz zeigt die App beim naechsten Oeffnen sonst den alten Stand. */
    private suspend fun keepPlan(active: Session) {
        val current = mutable.value as? UiState.SignedIn ?: return
        withContext(io) {
            current.start?.let { vault.write(Vault.PLAN, AppJson.encodeToString(Cached(it, current.loadedAt))) }
            current.absences?.let { vault.write(Vault.ABSENCES, AppJson.encodeToString(CachedAbsences(it, current.absencesLoadedAt))) }
        }
        if (session !== active) withContext(io) { vault.clear() }
    }

    fun confirm(shiftId: String) = act(
        shiftId, "Schicht bestätigt", reload = false,
        done = { state -> state.copy(start = state.start?.copy(shifts = state.start.shifts.map { if (it.id == shiftId) it.copy(confirmed = true) else it })) },
    ) { server.confirm(it, shiftId) }

    fun offerSwap(shiftId: String) {
        var informed: Int? = null
        act(
            UiState.swap(shiftId), null, reload = true,
            done = { state ->
                state.copy(notice = when (informed) {
                    null -> "Schicht zum Tausch angeboten"
                    0 -> "Angeboten, aber zurzeit kann niemand übernehmen. Sprich bitte die Leitung an."
                    1 -> "Zum Tausch angeboten. 1 Person hat eine Nachricht bekommen."
                    else -> "Zum Tausch angeboten. $informed Personen haben eine Nachricht bekommen."
                })
            },
        ) { informed = server.offerSwap(it, shiftId) }
    }

    fun withdrawSwap(shiftId: String) {
        val swap = (mutable.value as? UiState.SignedIn)?.start?.shifts?.find { it.id == shiftId }?.swap ?: return
        act(
            UiState.swap(shiftId), "Tauschangebot zurückgezogen", reload = true,
            done = { state -> state.copy(start = state.start?.copy(shifts = state.start.shifts.map { if (it.id == shiftId) it.copy(swap = null) else it })) },
        ) { server.withdrawSwap(it, swap.id) }
    }

    fun answer(offerId: String, accept: Boolean) = act(
        offerId, if (accept) "Danke! Die Schicht steht jetzt in deinem Plan." else "Absage gesendet", reload = true,
        done = { state -> state.copy(start = state.start?.copy(offers = state.start.offers.filter { it.id != offerId })) },
    ) { server.answer(it, offerId, accept) }

    fun stamp(stamp: Stamp) = act(
        UiState.CLOCK,
        when (stamp) { Stamp.START -> "Eingestempelt"; Stamp.PAUSE -> "Pause begonnen"; Stamp.RESUME -> "Pause beendet"; Stamp.STOP -> "Ausgestempelt" },
        reload = true,
    ) { server.stamp(it, stamp) }

    // --- Urlaub und andere Abwesenheiten

    private fun loadAbsences(quiet: Boolean = false) {
        val active = session ?: return
        loadingAbsences?.cancel()
        loadingAbsences = viewModelScope.launch {
            try {
                val absences = server.absences(active)
                if (session !== active) return@launch
                val now = clock()
                signedIn { it.copy(absences = absences, absencesLoadedAt = now, absencesProblem = null) }
                withContext(io) { vault.write(Vault.ABSENCES, AppJson.encodeToString(CachedAbsences(absences, now))) }
                if (session !== active) withContext(io) { vault.clear() }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                if (session === active && !expired(error) && !quiet) signedIn { it.copy(absencesProblem = explain(error)) }
            }
        }
    }

    fun openForm() = signedIn { it.copy(form = AbsenceForm()) }
    fun closeForm() = signedIn { if (it.form?.sending == true) it else it.copy(form = null) }

    /** Zeigt vor dem Absenden, was der Zeitraum kostet. */
    fun checkForm(from: LocalDate?, to: LocalDate?, categoryId: String) {
        val active = session ?: return
        val userId = (mutable.value as? UiState.SignedIn)?.start?.userId ?: return
        checking?.cancel()
        form { it.copy(impact = null, problem = null) }
        if (from == null || to == null) return
        checking = viewModelScope.launch {
            try {
                val impact = server.impact(active, userId, from, to, categoryId)
                form { it.copy(impact = impact) }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                if (session === active && !expired(error)) form { it.copy(problem = explain(error)) }
            }
        }
    }

    fun sendForm(from: LocalDate, to: LocalDate, categoryId: String, note: String) {
        val active = session ?: return
        val current = mutable.value as? UiState.SignedIn ?: return
        if (current.form == null || current.form.sending) return
        val userId = current.start?.userId ?: return
        form { it.copy(sending = true, problem = null) }
        viewModelScope.launch {
            try {
                server.requestAbsence(active, userId, from, to, categoryId, note)
                if (session !== active) return@launch
                signedIn { it.copy(form = null, notice = "An die Leitung gesendet") }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                if (session !== active || expired(error)) return@launch
                form { it.copy(sending = false, problem = explain(error)) }
            }
            loadAbsences()
        }
    }

    fun withdraw(id: String) = act(
        id, "Eintrag zurückgezogen", reload = true,
        done = { state -> state.copy(absences = state.absences?.copy(absences = state.absences.absences.filter { it.id != id })) },
    ) { server.withdrawAbsence(it, id) }

    // --- Ueberstunden und Minusstunden

    fun openHours() = signedIn { it.copy(hoursForm = HoursForm()) }
    fun closeHours() = signedIn { if (it.hoursForm?.sending == true) it else it.copy(hoursForm = null) }

    /** [minutes] ist negativ, wenn kuerzer gearbeitet wurde. */
    fun sendHours(day: LocalDate, minutes: Int, reason: String) {
        val active = session ?: return
        val form = (mutable.value as? UiState.SignedIn)?.hoursForm ?: return
        if (form.sending) return
        signedIn { it.copy(hoursForm = HoursForm(sending = true)) }
        viewModelScope.launch {
            try {
                server.reportHours(active, day, minutes, reason)
                if (session !== active) return@launch
                signedIn { it.copy(hoursForm = null, notice = "Meldung gesendet") }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                if (session !== active || expired(error)) return@launch
                signedIn { it.copy(hoursForm = it.hoursForm?.copy(sending = false, problem = explain(error))) }
            }
            load(again = true)
        }
    }

    fun withdrawHours(id: String) = act(
        id, "Meldung zurückgezogen", reload = true,
        done = { state -> state.copy(start = state.start?.copy(hours = state.start.hours?.let { h -> h.copy(entries = h.entries.filter { it.id != id }) })) },
    ) { server.withdrawHours(it, id) }

    // --- Benachrichtigungen

    private suspend fun checkPush(active: Session, start: Start) {
        val (setup, later) = withContext(io) { vault.load<PushSetup>(Vault.PUSH) to (vault.read(Vault.PUSH_LATER) != null) }
        val status = when {
            start.push == null || !push.available -> PushStatus.UNAVAILABLE
            setup == null -> PushStatus.OFF
            push.permitted -> PushStatus.ON
            else -> PushStatus.BLOCKED
        }
        signedIn { it.copy(push = status, offerPush = status == PushStatus.OFF && !later) }
        // Kannte Google das Handy einmal nicht, hat der Server die Adresse geloescht. Dann nicht erst beim naechsten Start neu anmelden.
        if (status != PushStatus.ON || (pushRenewed && start.pushReady != false) || setup == null || start.push == null || switchingPush()) return
        pushRenewed = true
        try {
            val address = push.register(start.push)
            // Inzwischen aus- oder neu eingeschaltet: Das hat Vorrang.
            if (switchingPush() || withContext(io) { vault.load<PushSetup>(Vault.PUSH) }?.key != setup.key) return
            server.registerPush(active, address, setup.key, enable = false)
            if (session === active) withContext(io) { vault.write(Vault.PUSH, AppJson.encodeToString(PushSetup(start.push, setup.key, address))) }
        } catch (error: Exception) {
            if (error is CancellationException) throw error
            pushRenewed = false
        }
    }

    private fun switchingPush() = UiState.PUSH in (mutable.value as? UiState.SignedIn)?.busy.orEmpty()

    /** Aufrufen, nachdem Android die Erlaubnis erteilt hat. */
    fun enablePush() {
        val config = (mutable.value as? UiState.SignedIn)?.start?.push ?: return
        if (!push.permitted) {
            signedIn { it.copy(notice = "Benachrichtigungen sind in den Android-Einstellungen für diese App blockiert.") }
            return
        }
        var arrived = false
        act(
            UiState.PUSH, null, reload = false,
            done = {
                it.copy(push = PushStatus.ON, offerPush = false, notice = if (arrived) "Eingeschaltet. Eine Probenachricht ist unterwegs." else "Eingeschaltet, aber die Probenachricht ging nicht durch. Kommt auch später nichts an, schalte die Benachrichtigungen aus und wieder ein.")
            },
        ) { active ->
            val key = Base64.getEncoder().encodeToString(ByteArray(32).also { SecureRandom().nextBytes(it) })
            for (attempt in 1..PROBES) {
                val address = push.register(config)
                server.registerPush(active, address, key, enable = true)
                if (session !== active) return@act
                withContext(io) { vault.write(Vault.PUSH, AppJson.encodeToString(PushSetup(config, key, address))) }
                pushRenewed = true
                arrived = server.testPush(active)
                if (arrived) break
                // Ein gerade erst angemeldetes Handy kennt Google manchmal noch nicht.
                if (attempt < PROBES) delay(probeWait)
            }
        }
    }

    fun disablePush() = act(UiState.PUSH, "Benachrichtigungen sind aus", reload = false, done = { it.copy(push = PushStatus.OFF, offerPush = false) }) { active ->
        server.removePush(active)
        withContext(io) { vault.remove(Vault.PUSH); vault.write(Vault.PUSH_LATER, "1") }
        push.unregister()
    }

    fun postponePush() {
        signedIn { it.copy(offerPush = false) }
        viewModelScope.launch(io) { vault.write(Vault.PUSH_LATER, "1") }
    }

    fun logout() {
        val active = session ?: return
        session = null
        stopLoading()
        mutable.value = UiState.SignedOut(active.server, busy = true)
        viewModelScope.launch {
            withContext(io) { vault.clear() }
            val reached = try {
                server.logout(active)
                true
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                false
            }
            push.unregister()
            mutable.value = UiState.SignedOut(active.server, message = if (reached) null else "Abgemeldet. Der Server war nicht erreichbar – entferne dieses Handy bitte noch im Browser unter „Handys mit der App“.")
        }
    }

    fun noticeShown() = signedIn { it.copy(notice = null) }

    /** Der Server kennt die Anmeldung nicht mehr: alles Lokale loeschen. */
    private suspend fun expired(error: Exception): Boolean {
        if ((error as? ServerException)?.status != 401) return false
        val address = session?.server.orEmpty()
        session = null
        withContext(io) { vault.clear() }
        mutable.value = UiState.SignedOut(address, message = "Deine Anmeldung ist nicht mehr gültig. Bitte melde dich neu an.")
        return true
    }

    private companion object { const val PROBES = 3 }

    private fun stopLoading() { loading?.cancel(); loadingAbsences?.cancel(); checking?.cancel() }
    private fun form(change: (AbsenceForm) -> AbsenceForm) = signedIn { it.copy(form = it.form?.let(change)) }
    private fun signedIn(change: (UiState.SignedIn) -> UiState.SignedIn) = mutable.update { if (it is UiState.SignedIn) change(it) else it }
}
