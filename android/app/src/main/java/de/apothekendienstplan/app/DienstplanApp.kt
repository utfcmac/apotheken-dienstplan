package de.apothekendienstplan.app

import android.app.Application
import de.apothekendienstplan.app.data.KeystoreVault
import de.apothekendienstplan.app.data.Server
import de.apothekendienstplan.app.data.Vault
import de.apothekendienstplan.app.data.load
import de.apothekendienstplan.app.push.FirebaseGate
import de.apothekendienstplan.app.push.PushSetup
import de.apothekendienstplan.app.push.createChannel
import kotlinx.coroutines.flow.MutableSharedFlow

class DienstplanApp : Application() {
    val server by lazy { Server() }
    val vault by lazy { KeystoreVault(this) }
    val push by lazy { FirebaseGate(this) }
    /** Meldet der offenen App, dass es etwas Neues gibt. */
    val news = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    /** Die App ist zu sehen und zeigt Neues selbst als Hinweis am unteren Rand. */
    @Volatile var announces = false

    override fun onCreate() {
        super.onCreate()
        createChannel(this)
        vault.load<PushSetup>(Vault.PUSH)?.let { runCatching { push.prepare(it.config) } }
    }
}
