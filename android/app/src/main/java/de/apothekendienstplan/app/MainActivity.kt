package de.apothekendienstplan.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import de.apothekendienstplan.app.ui.DienstplanTheme
import de.apothekendienstplan.app.ui.LoginScreen
import de.apothekendienstplan.app.ui.ShiftsScreen

class MainActivity : ComponentActivity() {
    private val model: MainViewModel by viewModels {
        viewModelFactory {
            initializer {
                val app = application as DienstplanApp
                MainViewModel(app.server, app.vault, allowHttp = BuildConfig.DEBUG)
            }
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
                    is UiState.SignedOut -> LoginScreen(current, testVersion = BuildConfig.DEBUG, onLogin = model::login)
                    is UiState.SignedIn -> ShiftsScreen(current, onRefresh = model::refresh, onConfirm = model::confirm, onLogout = model::logout, onNoticeShown = model::noticeShown)
                }
            }
        }
    }
}
