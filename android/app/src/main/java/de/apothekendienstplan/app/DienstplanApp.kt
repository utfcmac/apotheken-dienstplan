package de.apothekendienstplan.app

import android.app.Application
import de.apothekendienstplan.app.data.KeystoreVault
import de.apothekendienstplan.app.data.Server

class DienstplanApp : Application() {
    val server by lazy { Server() }
    val vault by lazy { KeystoreVault(this) }
}
