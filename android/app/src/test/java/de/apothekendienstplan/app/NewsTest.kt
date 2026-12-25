package de.apothekendienstplan.app

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import de.apothekendienstplan.app.push.News
import de.apothekendienstplan.app.push.clearSeenNews
import de.apothekendienstplan.app.push.createChannel
import de.apothekendienstplan.app.push.showNews
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class NewsTest {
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
