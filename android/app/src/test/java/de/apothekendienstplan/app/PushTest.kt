package de.apothekendienstplan.app

import de.apothekendienstplan.app.push.openNews
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Der verschluesselte Text stammt vom Server (seal in src/lib/firebase.ts). */
class PushTest {
    private val key = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="
    private val sealed = "HK0HZQ8NHpTxu9Rhgmv98nl9FILhykwi2pBbHh/rSyPkeB8uB3L3ts4XkDPPk4tA4uImizbs8vYJ91wQNJZEVw/ND/5HAvoXks9IbCIxKFLzxQJ5ZO24Bf8+l1fqE9UbMAvciVyAKbfG1PjPb6phjBZE+pfH6NCnDobcOK1k43Raog=="

    @Test fun opensWhatTheServerSealed() {
        val news = openNews(sealed, key)!!
        assertEquals("Kannst du einspringen?", news.title)
        assertEquals("Mo., 04.01., 08:00–16:00 · Äskulap", news.text)
        assertEquals("/dashboard", news.link)
    }

    @Test fun foreignOrDamagedMessagesAreIgnored() {
        assertNull(openNews(sealed, "A".repeat(43) + "="))
        assertNull(openNews(sealed.replaceRange(30, 31, if (sealed[30] == 'x') "y" else "x"), key))
        for (bad in listOf("", "kein base64!", "AAAA")) assertNull(openNews(bad, key))
    }
}
