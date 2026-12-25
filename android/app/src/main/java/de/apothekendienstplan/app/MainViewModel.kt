package de.apothekendienstplan.app

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import de.apothekendienstplan.app.data.AppJson
import de.apothekendienstplan.app.data.Cached
import de.apothekendienstplan.app.data.Server
import de.apothekendienstplan.app.data.ServerException
import de.apothekendienstplan.app.data.Session
import de.apothekendienstplan.app.data.Start
import de.apothekendienstplan.app.data.Vault
import de.apothekendienstplan.app.data.explain
import de.apothekendienstplan.app.data.isInLocalNetwork
import de.apothekendienstplan.app.data.serverAddress
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

sealed interface UiState {
    data object Opening : UiState

    data class SignedOut(val server: String = "", val busy: Boolean = false, val message: String? = null) : UiState

    data class SignedIn(
        val start: Start? = null,
        val loadedAt: Long = 0,
        val loading: Boolean = false,
        /** Warum der angezeigte Plan nicht frisch ist. */
        val problem: String? = null,
        val confirming: Set<String> = emptySet(),
        /** Einmaliger Hinweis am unteren Rand. */
        val notice: String? = null,
    ) : UiState
}

class MainViewModel(
    private val server: Server,
    private val vault: Vault,
    private val allowHttp: Boolean,
    private val io: CoroutineDispatcher = Dispatchers.IO,
    private val clock: () -> Long = System::currentTimeMillis,
) : ViewModel() {
    private val mutable = MutableStateFlow<UiState>(UiState.Opening)
    val state: StateFlow<UiState> = mutable.asStateFlow()
    private var session: Session? = null
    private var loading: Job? = null

    init {
        viewModelScope.launch {
            val (saved, cached) = withContext(io) {
                val saved = vault.read(SESSION)?.let { runCatching { AppJson.decodeFromString<Session>(it) }.getOrNull() }
                saved to vault.read(PLAN)?.let { runCatching { AppJson.decodeFromString<Cached>(it) }.getOrNull() }
            }
            session = saved
            if (saved == null) mutable.value = UiState.SignedOut()
            else {
                mutable.value = UiState.SignedIn(cached?.start, cached?.loadedAt ?: 0)
                refresh()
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
                withContext(io) { vault.write(SESSION, AppJson.encodeToString(created)) }
                session = created
                mutable.value = UiState.SignedIn()
                refresh()
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                mutable.value = UiState.SignedOut(address, message = explain(error))
            }
        }
    }

    fun refresh() {
        val active = session ?: return
        if ((mutable.value as? UiState.SignedIn)?.loading != false) return
        signedIn { it.copy(loading = true) }
        loading = viewModelScope.launch {
            try {
                val start = server.start(active)
                if (session !== active) return@launch
                val now = clock()
                signedIn { it.copy(start = start, loadedAt = now, loading = false, problem = null) }
                withContext(io) { vault.write(PLAN, AppJson.encodeToString(Cached(start, now))) }
                // Waehrenddessen abgemeldet: nichts zuruecklassen.
                if (session !== active) withContext(io) { vault.clear() }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                if (session === active && !expired(error)) signedIn { it.copy(loading = false, problem = explain(error)) }
            }
        }
    }

    fun confirm(shiftId: String) {
        val active = session ?: return
        val current = mutable.value as? UiState.SignedIn ?: return
        if (shiftId in current.confirming) return
        signedIn { it.copy(confirming = it.confirming + shiftId) }
        viewModelScope.launch {
            try {
                server.confirm(active, shiftId)
                signedIn { state ->
                    state.copy(
                        start = state.start?.copy(shifts = state.start.shifts.map { if (it.id == shiftId) it.copy(confirmed = true) else it }),
                        confirming = state.confirming - shiftId,
                        notice = "Schicht bestätigt",
                    )
                }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                if (!expired(error)) signedIn { it.copy(confirming = it.confirming - shiftId, notice = explain(error)) }
                // Vermutlich hat sich der Plan geaendert.
                if (error is ServerException) refresh()
            }
        }
    }

    fun logout() {
        val active = session ?: return
        session = null
        loading?.cancel()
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

    private fun signedIn(change: (UiState.SignedIn) -> UiState.SignedIn) = mutable.update { if (it is UiState.SignedIn) change(it) else it }

    private companion object {
        const val SESSION = "session"
        const val PLAN = "plan"
    }
}
