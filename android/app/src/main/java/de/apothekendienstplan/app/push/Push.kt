package de.apothekendienstplan.app.push

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailabilityLight
import com.google.android.gms.tasks.Task
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.installations.FirebaseInstallations
import com.google.firebase.messaging.FirebaseMessaging
import de.apothekendienstplan.app.data.AppJson
import de.apothekendienstplan.app.data.PushConfig
import de.apothekendienstplan.app.data.PushException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.Serializable
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Eingeschaltete Benachrichtigungen dieses Handys. */
@Serializable
data class PushSetup(val config: PushConfig, val key: String, val address: String)

@Serializable
data class News(val title: String, val text: String, val link: String = "/dashboard")

/** Oeffnet eine Nachricht. Google leitet nur den verschluesselten Text weiter; null, wenn er nicht passt. */
fun openNews(sealed: String, key: String): News? = runCatching {
    val data = Base64.getDecoder().decode(sealed)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(Base64.getDecoder().decode(key), "AES"), GCMParameterSpec(128, data, 0, 12))
    AppJson.decodeFromString<News>(String(cipher.doFinal(data, 12, data.size - 12)))
}.getOrNull()

/** Verbindung zu Firebase; in Tests ersetzt. */
interface PushGate {
    /** Ohne Google-Play-Dienste kommt nie eine Nachricht an. */
    val available: Boolean
    /** Duerfen Benachrichtigungen erscheinen? */
    val permitted: Boolean
    /** Meldet das Handy an und liefert seine Kennung. */
    suspend fun register(config: PushConfig): String
    suspend fun unregister()
}

class FirebaseGate(private val context: Context) : PushGate {
    override val available: Boolean
        get() = GoogleApiAvailabilityLight.getInstance().isGooglePlayServicesAvailable(context) == ConnectionResult.SUCCESS

    override val permitted: Boolean
        get() = (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
            NotificationManagerCompat.from(context).areNotificationsEnabled()

    /** Auch beim Start noetig: eine Nachricht kann die geschlossene App wecken. */
    fun prepare(config: PushConfig) {
        val options = FirebaseOptions.Builder().setProjectId(config.projectId).setApplicationId(config.appId).setApiKey(config.apiKey).setGcmSenderId(config.senderId).build()
        val current = FirebaseApp.getApps(context).firstOrNull { it.name == FirebaseApp.DEFAULT_APP_NAME }
        if (current?.options == options) return
        // Anderer Server mit eigenem Firebase-Projekt.
        current?.delete()
        FirebaseApp.initializeApp(context, options)
    }

    override suspend fun register(config: PushConfig): String = try {
        withTimeout(30_000) {
            prepare(config)
            FirebaseMessaging.getInstance().register().result()
            FirebaseInstallations.getInstance().id.result()
        }
    } catch (error: TimeoutCancellationException) {
        throw PushException(error)
    } catch (error: CancellationException) {
        throw error
    } catch (error: Exception) {
        throw PushException(error)
    }

    override suspend fun unregister() {
        // Der Server kennt das Handy dann schon nicht mehr; hier geht es nur ums Aufraeumen.
        runCatching { if (FirebaseApp.getApps(context).isNotEmpty()) withTimeout(10_000) { FirebaseMessaging.getInstance().unregister().result() } }
    }
}

private suspend fun <T> Task<T>.result(): T = suspendCancellableCoroutine { waiting ->
    addOnCompleteListener { task ->
        if (task.isSuccessful) waiting.resume(task.result) else waiting.resumeWithException(task.exception ?: IllegalStateException("abgebrochen"))
    }
}
