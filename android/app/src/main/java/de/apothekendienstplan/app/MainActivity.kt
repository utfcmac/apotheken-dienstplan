package de.apothekendienstplan.app

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import de.apothekendienstplan.app.ui.DienstplanTheme
import de.apothekendienstplan.app.ui.LoginScreen
import de.apothekendienstplan.app.ui.ShiftsScreen
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val model: MainViewModel by viewModels {
        viewModelFactory {
            initializer {
                val app = application as DienstplanApp
                MainViewModel(app.server, app.vault, allowHttp = BuildConfig.DEBUG)
            }
        }
    }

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
        setContent {
            DienstplanTheme {
                val state by model.state.collectAsStateWithLifecycle()
                // Beim Oeffnen und bei jeder Rueckkehr in die App den Plan auffrischen.
                LifecycleStartEffect(Unit) {
                    model.refresh()
                    onStopOrDispose { }
                }
                when (val current = state) {
                    UiState.Opening -> Unit
                    is UiState.SignedOut -> LoginScreen(current, testVersion = BuildConfig.DEBUG, onLogin = ::login)
                    is UiState.SignedIn -> ShiftsScreen(current, onRefresh = model::refresh, onConfirm = model::confirm, onLogout = model::logout, onNoticeShown = model::noticeShown)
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

    private companion object { const val ANDROID_17 = 37 }
}
