package de.apothekendienstplan.app.push

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import de.apothekendienstplan.app.DienstplanApp
import de.apothekendienstplan.app.MainActivity
import de.apothekendienstplan.app.R
import de.apothekendienstplan.app.data.AppJson
import de.apothekendienstplan.app.data.Session
import de.apothekendienstplan.app.data.Vault
import de.apothekendienstplan.app.data.load
import kotlinx.coroutines.runBlocking

/** Nimmt Nachrichten von Firebase an. Beide Aufrufe kommen auf einem Hintergrund-Thread. */
class PushService : FirebaseMessagingService() {
    private val app get() = application as DienstplanApp

    override fun onMessageReceived(message: RemoteMessage) {
        // Ohne passenden Schluessel (z. B. nach dem Abmelden) erscheint nichts.
        val setup = app.vault.load<PushSetup>(Vault.PUSH) ?: return
        val news = message.data["n"]?.let { openNews(it, setup.key) } ?: return
        if (belongsInBar(news.link, app.announces)) showNews(this, news)
        app.news.tryEmit(Unit)
    }

    /** Firebase hat dem Handy eine neue Kennung gegeben. */
    override fun onRegistered(installationId: String) {
        val setup = app.vault.load<PushSetup>(Vault.PUSH) ?: return
        val session = app.vault.load<Session>(Vault.SESSION) ?: return
        if (setup.address == installationId) return
        // Klappt es nicht, meldet sich die App beim naechsten Oeffnen.
        runCatching {
            runBlocking { app.server.registerPush(session, installationId, setup.key, enable = false) }
            app.vault.write(Vault.PUSH, AppJson.encodeToString(setup.copy(address = installationId)))
        }
    }
}

const val LINK = "link"
const val TITLE = "titel"
const val TEXT = "text"
private const val CHANNEL = "dienstplan"
/** Kennzeichen der Benachrichtigungen, deren Inhalt die App selbst zeigt. */
private const val IN_APP = "in-app"

/** Freigaben und Antraege stehen zwar auf der Startseite, bearbeiten lassen sie sich aber nur im Browser. */
private val BROWSER_ONLY = listOf("/dashboard#antrag-", "/dashboard#korrektur-", "/dashboard#stunden-")
private val SCREENS = listOf("/dashboard", "/schedule/employee", "/employees/absences", "/time")

/** Diese Ziele zeigt die App selbst, alles andere oeffnet der Browser. */
fun opensInApp(link: String) = !link.startsWith("/") || (SCREENS.any(link::startsWith) && BROWSER_ONLY.none(link::startsWith))

/** Adresse der Probenachricht. Sie steht nicht unter den Neuigkeiten und soll zeigen, dass Benachrichtigungen ankommen. */
const val PROBE = "/dashboard?probe=1"

/** Zeigt die offene App das Neue schon selbst, waere die Benachrichtigung doppelt. Was in den Browser fuehrt, bleibt zum Antippen. */
fun belongsInBar(link: String, appAnnounces: Boolean) = link == PROBE || !(appAnnounces && opensInApp(link))

/** Wer die App oeffnet, sieht diese Neuigkeiten dort. Sonst bliebe die Zahl am App-Symbol stehen. Nachrichten fuer den Browser bleiben. */
fun clearSeenNews(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.activeNotifications.filter { it.tag == IN_APP }.forEach { manager.cancel(it.tag, it.id) }
}

fun createChannel(context: Context) {
    val channel = NotificationChannel(CHANNEL, "Dienstplan", NotificationManager.IMPORTANCE_HIGH).apply { description = "Neue Schichten, Anfragen zum Einspringen und Entscheidungen zu Anträgen" }
    context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
}

@SuppressLint("MissingPermission")
fun showNews(context: Context, news: News) {
    if (!FirebaseGate(context).permitted) return
    val id = System.nanoTime().toInt()
    val open = PendingIntent.getActivity(
        context, id, Intent(context, MainActivity::class.java).putExtra(LINK, news.link).putExtra(TITLE, news.title).putExtra(TEXT, news.text).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE,
    )
    fun builder() = NotificationCompat.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_shifts).setColor(context.getColor(R.color.marke))
    // Auf dem Sperrbildschirm ohne Inhalt, wenn das Handy vertrauliche Inhalte verbirgt.
    val hidden: Notification = builder().setContentTitle("Neuigkeit im Dienstplan").build()
    NotificationManagerCompat.from(context).notify(
        if (opensInApp(news.link)) IN_APP else null,
        id,
        builder().setContentTitle(news.title).setContentText(news.text).setStyle(NotificationCompat.BigTextStyle().bigText(news.text))
            .setContentIntent(open).setAutoCancel(true).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(hidden).build(),
    )
}
