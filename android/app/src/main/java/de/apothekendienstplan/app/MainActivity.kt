package de.apothekendienstplan.app

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import de.apothekendienstplan.app.push.LINK
import de.apothekendienstplan.app.push.TEXT
import de.apothekendienstplan.app.push.TITLE
import de.apothekendienstplan.app.push.clearSeenNews
import de.apothekendienstplan.app.push.opensInApp
import de.apothekendienstplan.app.ui.Actions
import de.apothekendienstplan.app.ui.DienstplanTheme
import de.apothekendienstplan.app.ui.HomeScreen
import de.apothekendienstplan.app.ui.LoginScreen
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val model: MainViewModel by viewModels {
        viewModelFactory {
            initializer {
                val app = application as DienstplanApp
                MainViewModel(app.server, app.vault, app.push, allowHttp = BuildConfig.DEBUG)
            }
        }
    }
    private val permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { model.enablePush() }

    private var pendingLogin: Login? = null
    private val localNetworkRequest = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val login = pendingLogin
        pendingLogin = null
        if (login != null) {
            if (granted) model.login(login.server, login.email, login.password) else model.localNetworkDenied(login.server)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) follow(intent)
        // Nur solange die App zu sehen ist, sonst laege beim Antippen der Benachrichtigung schon derselbe Hinweis bereit.
        // Entscheidungen der Leitung sollen auch ohne Push von selbst erscheinen.
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch { (application as DienstplanApp).news.collect { model.refresh() } }
                while (true) {
                    delay(LOOK_FOR_NEWS_MS)
                    model.lookForNews()
                }
            }
        }
        setContent {
            DienstplanTheme {
                val state by model.state.collectAsStateWithLifecycle()
                // Beim Oeffnen und bei jeder Rueckkehr in die App den Plan auffrischen.
                LifecycleStartEffect(Unit) {
                    model.refresh()
                    clearSeenNews(this@MainActivity)
                    onStopOrDispose { }
                }
                // Ein aelterer Server liefert keine Neuigkeiten, dann bleibt es bei der Benachrichtigung.
                val announces = (state as? UiState.SignedIn)?.start?.news != null
                LifecycleStartEffect(announces) {
                    val app = application as DienstplanApp
                    app.announces = announces
                    onStopOrDispose { app.announces = false }
                }
                val actions = remember {
                    Actions(
                        refresh = model::refresh, show = model::show, confirm = model::confirm, offerSwap = model::offerSwap, withdrawSwap = model::withdrawSwap, answer = model::answer, stamp = model::stamp,
                        openForm = model::openForm, closeForm = model::closeForm, checkForm = model::checkForm, sendForm = model::sendForm, withdraw = model::withdraw,
                        openHours = model::openHours, closeHours = model::closeHours, sendHours = model::sendHours, withdrawHours = model::withdrawHours,
                        enablePush = { if (Build.VERSION.SDK_INT >= 33) permission.launch(Manifest.permission.POST_NOTIFICATIONS) else model.enablePush() },
                        disablePush = model::disablePush, postponePush = model::postponePush,
                        openPushSettings = { startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)) },
                        logout = model::logout, noticeShown = model::noticeShown, newsShown = model::newsShown,
                    )
                }
                when (val current = state) {
                    UiState.Opening -> Unit
                    is UiState.SignedOut -> LoginScreen(current, testVersion = BuildConfig.DEBUG, onLogin = ::login)
                    is UiState.SignedIn -> HomeScreen(current, actions)
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        follow(intent)
    }

    /** Ziel einer angetippten Benachrichtigung. Was die App nicht kennt, oeffnet der Browser. */
    private fun follow(intent: Intent) {
        val link = intent.getStringExtra(LINK) ?: return
        intent.removeExtra(LINK)
        model.alreadyRead(intent.getStringExtra(TITLE).orEmpty(), intent.getStringExtra(TEXT).orEmpty())
        when {
            link.startsWith("/employees/absences") -> model.show(Tab.ABSENCES)
            link.startsWith("/time") -> model.show(Tab.CLOCK)
            opensInApp(link) -> model.show(Tab.SHIFTS)
            else -> lifecycleScope.launch {
                if (model.state.first { it !is UiState.Opening } !is UiState.SignedIn) return@launch
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(model.serverAddress + link)))
                } catch (_: ActivityNotFoundException) {
                    // Kein Browser installiert: die App bleibt offen.
                }
            }
        }
    }

    /** Ab Android 17 erreicht die App Server im eigenen Netz nur mit Erlaubnis; ohne sie liefe die Anmeldung stumm in eine Zeitueberschreitung. */
    private fun login(server: String, email: String, password: String) {
        lifecycleScope.launch {
            if (!hasLocalNetworkAccess() && model.needsLocalNetwork(server)) {
                pendingLogin = Login(server, email, password)
                localNetworkRequest.launch(Manifest.permission.ACCESS_LOCAL_NETWORK)
            } else model.login(server, email, password)
        }
    }

    private fun hasLocalNetworkAccess() = Build.VERSION.SDK_INT < ANDROID_17 ||
            checkSelfPermission(Manifest.permission.ACCESS_LOCAL_NETWORK) == PackageManager.PERMISSION_GRANTED

    private class Login(val server: String, val email: String, val password: String)

    private companion object {
        const val ANDROID_17 = 37
        const val LOOK_FOR_NEWS_MS = 15_000L
    }
}
