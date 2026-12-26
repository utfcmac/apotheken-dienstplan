package de.apothekendienstplan.app

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import de.apothekendienstplan.app.push.News
import de.apothekendienstplan.app.push.belongsInBar
import de.apothekendienstplan.app.push.clearSeenNews
import de.apothekendienstplan.app.push.createChannel
import de.apothekendienstplan.app.push.opensInApp
import de.apothekendienstplan.app.push.showNews
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class NewsTest {
    @Test fun linksOpenWhereTheyCanBeHandled() {
        for (link in listOf("/dashboard", "/dashboard#schicht-1", "/dashboard#einspringen", "/schedule/employee/02-2027#tag-2027-01-11", "/employees/absences?ansicht=monat&monat=02-2027#abwesenheit-1", "/time#stunden-1")) assertTrue(link, opensInApp(link))
        for (link in listOf("/dashboard#antrag-1", "/dashboard#korrektur-1", "/dashboard#stunden-1", "/schedule/flexible/02-2027?standort=1#schicht-1", "/portal/inbox?id=1")) assertFalse(link, opensInApp(link))
    }

    @Test fun openAppIsNotToldTwice() {
        assertFalse(belongsInBar("/time#stunden-1", appAnnounces = true))
        assertTrue(belongsInBar("/time#stunden-1", appAnnounces = false))
        assertTrue(belongsInBar("/dashboard#antrag-1", appAnnounces = true))
        // Die Probe steht nicht unter den Neuigkeiten.
        assertTrue(belongsInBar("/dashboard?probe=1", appAnnounces = true))
        assertTrue(opensInApp("/dashboard?probe=1"))
    }

    @Test fun openingTheAppClearsOnlyWhatItShowsItself() {
        val app: Application = RuntimeEnvironment.getApplication()
        shadowOf(app).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        createChannel(app)
        val manager = app.getSystemService(NotificationManager::class.java)
        fun titles() = manager.activeNotifications.map { it.notification.extras.getString(Notification.EXTRA_TITLE) }.toSet()

        showNews(app, News("Anfrage", "Samstag", "/dashboard"))
        showNews(app, News("Antrag", "Urlaub", "/employees/absences"))
        showNews(app, News("Nachricht", "Neue Nachricht", "/portal/inbox"))
        assertEquals(setOf("Anfrage", "Antrag", "Nachricht"), titles())

        clearSeenNews(app)
        assertEquals(setOf("Nachricht"), titles())
    }
}
