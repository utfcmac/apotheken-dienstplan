package de.apothekendienstplan.app

import androidx.lifecycle.viewModelScope
import de.apothekendienstplan.app.data.PushConfig
import de.apothekendienstplan.app.data.PushException
import de.apothekendienstplan.app.data.Server
import de.apothekendienstplan.app.data.Stamp
import de.apothekendienstplan.app.data.Vault
import de.apothekendienstplan.app.push.PushGate
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.job
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap

class MemoryVault : Vault {
    val data = ConcurrentHashMap<String, String>()
    override fun read(name: String) = data[name]
    override fun write(name: String, text: String) { data[name] = text }
    override fun remove(name: String) { data.remove(name) }
    override fun clear() = data.clear()
}

class FakeGate(override var permitted: Boolean = true) : PushGate {
    override var available = true
    var fails = false
    var registrations = 0
    override suspend fun register(config: PushConfig): String { registrations++; if (fails) throw PushException(IllegalStateException()); return "kennung-" + config.projectId }
    override suspend fun unregister() = Unit
}

suspend inline fun <reified S : UiState> MainViewModel.await(crossinline ready: (S) -> Boolean): S = withTimeout(15_000) { state.first { it is S && ready(it) } as S }

@RunWith(RobolectricTestRunner::class)
class ModelTest {
    private val web = MockWebServer()
    private val vault = MemoryVault()
    private val gate = FakeGate()
    private val plan = """{"firstName":"Max","organization":"Muster-Apotheke","shifts":[{"id":"s1","date":"2099-01-05","from":"08:00","to":"16:00","confirmed":false}]}"""
    private fun answer(body: String, code: Int = 200) = web.enqueue(MockResponse.Builder().code(code).setHeader("Content-Type", "application/json").body(body).build())
    private val models = mutableListOf<MainViewModel>()
    private fun model() = MainViewModel(Server(), vault, gate, allowHttp = true, probeWait = 10).also { models += it }

    @Before fun open() { Dispatchers.setMain(Dispatchers.Unconfined); web.start() }
    // Erst wenn keine Anfrage mehr laeuft, darf der Test-Dispatcher weg. Sonst scheitert der Test je nach Tempo des Rechners.
    @After fun close() {
        models.forEach { it.viewModelScope.cancel() }
        web.close()
        runBlocking { models.forEach { it.viewModelScope.coroutineContext.job.join() } }
        Dispatchers.resetMain()
    }

    private suspend fun signedIn(): MainViewModel {
        answer("""{"token":"geheim"}"""); answer(plan)
        val model = model()
        model.await<UiState.SignedOut> { true }
        model.login(web.url("/login").toString(), " max@example.org ", "pw")
        model.await<UiState.SignedIn> { it.start != null && !it.loading }
        return model
    }

    @Test fun loginLoadsAndStoresPlan() = runBlocking {
        signedIn()
        val login = web.takeRequest()
        assertEquals("/api/app/login", login.target)
        assertNull(login.headers["Authorization"])
        assertTrue(login.body!!.utf8().contains("\"email\":\"max@example.org\""))
        assertEquals("Bearer geheim", web.takeRequest().headers["Authorization"])
        withTimeout(5000) { while (vault.data.size < 2) kotlinx.coroutines.delay(20) }
        assertTrue(vault.data.values.none { "pw" == it || "\"password\"" in it })
    }

    @Test fun wrongPasswordShowsServerMessage() = runBlocking {
        answer("""{"error":"E-Mail oder Passwort stimmt nicht."}""", 401)
        val model = model()
        model.await<UiState.SignedOut> { true }
        model.login(web.url("/").toString(), "a@b.de", "x")
        assertEquals("E-Mail oder Passwort stimmt nicht.", model.await<UiState.SignedOut> { it.message != null }.message)
        assertTrue(vault.data.isEmpty())
    }

    @Test fun planStaysReadableWithoutNetwork() = runBlocking {
        signedIn()
        withTimeout(5000) { while (vault.data.size < 2) kotlinx.coroutines.delay(20) }
        web.close()
        val restarted = model()
        val state = restarted.await<UiState.SignedIn> { it.problem != null }
        assertEquals("s1", state.start!!.shifts.single().id)
    }

    @Test fun revokedPhoneForgetsEverything() = runBlocking {
        val model = signedIn()
        answer("""{"error":"Bitte erneut anmelden."}""", 401)
        model.refresh()
        assertTrue(model.await<UiState.SignedOut> { it.message != null }.message!!.contains("nicht mehr gültig"))
        assertTrue(vault.data.isEmpty())
    }

    @Test fun confirmAndConflict() = runBlocking {
        val model = signedIn()
        answer("""{"booking":{}}""")
        model.confirm("s1")
        assertTrue(model.await<UiState.SignedIn> { it.notice != null }.start!!.shifts.single().confirmed)
        model.noticeShown()
        answer("""{"error":"Schicht nicht gefunden."}""", 404); answer(plan.replace(Regex("\\[.*]"), "[]"))
        model.confirm("s1")
        model.await<UiState.SignedIn> { it.start!!.shifts.isEmpty() && it.busy.isEmpty() }
        Unit
    }

    @Test fun swapIsOfferedAndWithdrawn() = runBlocking {
        val model = signedIn()
        repeat(2) { web.takeRequest() }
        answer("""{"request":{},"informed":0}"""); answer(plan.replace("\"confirmed\":false", "\"confirmed\":false,\"swap\":{\"id\":\"t1\",\"taken\":false}"))
        model.offerSwap("s1")
        assertEquals("t1", model.await<UiState.SignedIn> { it.start!!.shifts.single().swap != null && it.busy.isEmpty() && !it.loading }.start!!.shifts.single().swap!!.id)
        model.await<UiState.SignedIn> { it.notice == "Angeboten, aber zurzeit kann niemand übernehmen. Sprich bitte die Leitung an." }
        val request = web.takeRequest()
        assertEquals("POST /api/mod-requests", request.method + " " + request.target)
        assertEquals("""{"shiftId":"s1","kind":"SWAP"}""", request.body!!.utf8())
        web.takeRequest()
        answer("""{"success":true}"""); answer(plan)
        model.withdrawSwap("s1")
        model.await<UiState.SignedIn> { it.start!!.shifts.single().swap == null && it.busy.isEmpty() && !it.loading }
        assertEquals("DELETE /api/mod-requests/t1", web.takeRequest().let { it.method + " " + it.target })
    }

    @Test fun confirmedShiftStaysConfirmedWithoutNetwork() = runBlocking {
        val model = signedIn()
        answer("""{"booking":{}}""")
        model.confirm("s1")
        model.await<UiState.SignedIn> { it.notice != null }
        withTimeout(5000) { while ("\"confirmed\":true" !in vault.data[Vault.PLAN].orEmpty()) kotlinx.coroutines.delay(20) }
        web.close()
        assertTrue(model().await<UiState.SignedIn> { it.problem != null }.start!!.shifts.single().confirmed)
    }

    @Test fun hoursAreReported() = runBlocking {
        val model = signedIn()
        repeat(2) { web.takeRequest() }
        model.show(Tab.CLOCK)
        model.openHours()
        answer("""{"error":"Das Stundenkonto beginnt erst am 01.01.2099."}""", 400); answer(plan)
        model.sendHours(LocalDate.parse("2098-12-31"), -90, " Arzttermin ")
        assertTrue(model.await<UiState.SignedIn> { it.hoursForm?.problem != null && !it.loading }.hoursForm!!.problem!!.contains("beginnt erst"))
        val request = web.takeRequest()
        assertEquals("POST /api/balance-entries", request.method + " " + request.target)
        assertEquals("""{"date":"2098-12-31","minutes":-90,"reason":"Arzttermin"}""", request.body!!.utf8())
        web.takeRequest()
        answer("""{"entry":{}}""")
        answer(plan.dropLast(1) + ""","hours":{"balanceMinutes":-30,"until":"2099-01-02","entries":[{"id":"h1","date":"2099-01-02","minutes":-90,"reason":"Arzttermin","status":"PENDING"}]}}""")
        model.sendHours(LocalDate.parse("2099-01-02"), -90, "Arzttermin")
        val state = model.await<UiState.SignedIn> { it.start?.hours != null && !it.loading }
        assertNull(state.hoursForm)
        assertEquals(-90, state.start!!.hours!!.entries.single().minutes)
        answer("""{"deleted":true}"""); answer(plan)
        model.withdrawHours("h1")
        model.await<UiState.SignedIn> { it.start!!.hours == null && it.busy.isEmpty() }
        Unit
    }

    @Test fun logoutClearsPhoneEvenWithoutNetwork() = runBlocking {
        val model = signedIn()
        web.close()
        model.logout()
        assertTrue(model.await<UiState.SignedOut> { !it.busy }.message!!.contains("Handys mit der App"))
        assertTrue(vault.data.isEmpty())
    }

    @Test fun redirectsAndForeignPagesAreRefused() = runBlocking {
        web.enqueue(MockResponse.Builder().code(302).setHeader("Location", "https://example.org/").build())
        val model = model()
        model.await<UiState.SignedOut> { true }
        model.login(web.url("/").toString(), "a@b.de", "x")
        assertTrue(model.await<UiState.SignedOut> { it.message != null }.message!!.contains("kein Dienstplan"))
        assertEquals(1, web.requestCount)
    }

    // --- Alltag: hier antwortet der Server je nach Adresse, wie der echte.

    private val seen = java.util.concurrent.CopyOnWriteArrayList<String>()
    private var offers = """[{"id":"o1","date":"2099-01-07","from":"20:00","to":"08:00","endsNextDay":true,"nightDuty":true}]"""
    private var clock = "null"
    private var push = "null"
    private var pushReady = ""
    /** So viele Probenachrichten nimmt Google noch nicht an. */
    private var lostProbes = 0
    private var news = ""
    private var refuse: Pair<String, Int>? = null

    private suspend fun everyday(): MainViewModel {
        web.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.target.substringBefore('?')
                val sent = request.body?.utf8().orEmpty()
                seen += request.method + " " + path + " " + sent
                refuse?.let { (where, code) -> if (path.startsWith(where)) return json("""{"error":"Die Schicht ist inzwischen vergeben."}""", code) }
                return json(when (path) {
                    "/api/app/login" -> """{"token":"geheim"}"""
                    "/api/app/start" -> """{"userId":"u1","firstName":"Max","organization":"M","shifts":[],"offers":$offers,"clock":$clock,"push":$push$pushReady$news}"""
                    "/api/me/notifications" -> if (lostProbes > 0) { lostProbes--; """{"reached":1,"thisPhone":false}""" } else """{"reached":1,"thisPhone":true}"""
                    "/api/app/absences" -> """{"categories":[{"id":"k1","name":"Urlaub","vacation":true}],"absences":[{"id":"a1","from":"2099-02-02","to":"2099-02-06","category":"Urlaub","status":"PENDING","note":null}],"vacation":[{"year":2099,"total":30.5,"taken":3,"requested":5,"remaining":27.5}]}"""
                    "/api/absences/impact" -> """{"decides":false,"blocked":[{"name":"Inventur","from":"2099-03-02","to":"2099-03-02"}],"vacation":[{"year":2099,"days":5,"before":27.5,"after":22.5}],"shortages":[]}"""
                    else -> { if (path.startsWith("/api/offers/")) offers = "[]"; if ("START" in sent) clock = """{"date":"2099-01-05","from":"08:01","paused":false,"workedSeconds":3,"breakSeconds":0}"""; "{}" }
                })
            }
        }
        val model = model()
        model.await<UiState.SignedOut> { true }
        model.login(web.url("/").toString(), "max@example.org", "pw")
        model.await<UiState.SignedIn> { it.start != null && !it.loading }
        return model
    }
    private fun json(body: String, code: Int = 200) = MockResponse.Builder().code(code).setHeader("Content-Type", "application/json").body(body).build()

    @Test fun acceptingAnOffer() = runBlocking {
        val model = everyday()
        model.answer("o1", true)
        model.await<UiState.SignedIn> { it.notice != null && it.start!!.offers.isEmpty() && it.busy.isEmpty() && !it.loading }
        assertTrue(seen.contains("PATCH /api/offers/o1 {\"accept\":true}"))
    }

    @Test fun offerAlreadyTaken() = runBlocking {
        val model = everyday()
        refuse = "/api/offers/" to 409
        offers = "[]"
        model.answer("o1", true)
        val state = model.await<UiState.SignedIn> { it.notice != null && it.start!!.offers.isEmpty() && !it.loading }
        assertEquals("Die Schicht ist inzwischen vergeben.", state.notice)
    }

    @Test fun stamping() = runBlocking {
        val model = everyday()
        model.show(Tab.CLOCK)
        model.stamp(Stamp.START)
        val clock = model.await<UiState.SignedIn> { it.start!!.clock != null && it.busy.isEmpty() }.start!!.clock!!
        assertEquals(63, clock.worked(60))
        assertEquals(3, clock.copy(paused = true).worked(60))
        assertEquals(60, clock.copy(paused = true).pause(60))
        assertTrue(seen.contains("POST /api/time/watch {\"action\":\"START\"}"))
    }

    @Test fun stampingWithoutNetworkSaysSo() = runBlocking {
        val model = everyday()
        web.close()
        model.stamp(Stamp.START)
        val state = model.await<UiState.SignedIn> { it.notice != null && it.problem != null }
        assertTrue(state.notice!!.contains("Keine Verbindung"))
        assertNull(state.start!!.clock)
    }

    @Test fun requestingVacation() = runBlocking {
        val model = everyday()
        model.show(Tab.ABSENCES)
        assertEquals(27.5, model.await<UiState.SignedIn> { it.absences != null }.absences!!.vacation.single().remaining, 0.0)
        model.openForm()
        val from = LocalDate.parse("2099-03-02")
        model.checkForm(from, from.plusDays(4), "k1")
        val impact = model.await<UiState.SignedIn> { it.form?.impact != null }.form!!.impact!!
        assertEquals("Inventur", impact.blocked.single().name)
        assertEquals(22.5, impact.vacation!!.single().after, 0.0)
        refuse = "/api/absences" to 400
        model.sendForm(from, from.plusDays(4), "k1", " ")
        model.await<UiState.SignedIn> { it.form?.problem != null && !it.form!!.sending }
        refuse = null
        model.sendForm(from, from.plusDays(4), "k1", " Familie ")
        model.await<UiState.SignedIn> { it.form == null && it.notice == "An die Leitung gesendet" }
        assertTrue(seen.contains("""POST /api/absences {"userId":"u1","categoryId":"k1","dateFrom":"2099-03-02","dateTo":"2099-03-06","note":"Familie"}"""))
        model.withdraw("a1")
        model.await<UiState.SignedIn> { it.notice == "Eintrag zurückgezogen" }
        assertTrue(seen.any { it.startsWith("DELETE /api/absences/a1") })
    }

    @Test fun absencesStayReadableWithoutNetwork() = runBlocking {
        val model = everyday()
        model.show(Tab.ABSENCES)
        model.await<UiState.SignedIn> { it.absences != null }
        withTimeout(5000) { while (vault.data[Vault.ABSENCES] == null || vault.data[Vault.PLAN] == null) kotlinx.coroutines.delay(20) }
        web.close()
        val restarted = model()
        restarted.show(Tab.ABSENCES)
        val state = restarted.await<UiState.SignedIn> { it.absencesProblem != null }
        assertEquals("a1", state.absences!!.absences.single().id)
        assertTrue(state.absencesLoadedAt > 0)
        restarted.logout()
        restarted.await<UiState.SignedOut> { !it.busy }
        assertTrue(vault.data.isEmpty())
    }

    @Test fun notificationsOnAndOff() = runBlocking {
        push = """{"projectId":"p","appId":"1:2:android:3","apiKey":"k","senderId":"2"}"""
        val model = everyday()
        model.await<UiState.SignedIn> { it.offerPush && it.push == PushStatus.OFF }
        gate.fails = true
        model.enablePush()
        assertTrue(model.await<UiState.SignedIn> { it.notice != null }.notice!!.contains("Google"))
        assertNull(vault.data[Vault.PUSH])
        gate.fails = false
        model.await<UiState.SignedIn> { it.busy.isEmpty() && !it.loading }
        model.noticeShown()
        model.enablePush()
        model.await<UiState.SignedIn> { it.push == PushStatus.ON && !it.offerPush && it.busy.isEmpty() }
        val put = seen.first { it.startsWith("PUT /api/app/push") }
        assertTrue(put.contains("\"token\":\"kennung-p\"") && put.contains("\"enable\":true"))
        assertTrue(Regex("\"key\":\"[A-Za-z0-9+/]{43}=\"").containsMatchIn(put))
        assertTrue(seen.contains("POST /api/me/notifications {\"test\":true}"))

        // Beim naechsten Start meldet sich die App mit demselben Schluessel neu.
        val stored = vault.data[Vault.PUSH]!!
        val restarted = model()
        restarted.await<UiState.SignedIn> { it.push == PushStatus.ON }
        withTimeout(5000) { while (seen.count { it.startsWith("PUT /api/app/push") } < 2) kotlinx.coroutines.delay(20) }
        assertTrue(seen.last { it.startsWith("PUT /api/app/push") }.contains("\"enable\":false"))
        assertEquals(stored, vault.data[Vault.PUSH])

        gate.permitted = false
        restarted.refresh()
        restarted.await<UiState.SignedIn> { it.push == PushStatus.BLOCKED }
        restarted.disablePush()
        restarted.await<UiState.SignedIn> { it.push == PushStatus.OFF && !it.offerPush && it.busy.isEmpty() }
        assertNull(vault.data[Vault.PUSH])
    }

    @Test fun phoneUnknownToGoogleTriesAgain() = runBlocking {
        push = """{"projectId":"p","appId":"1:2:android:3","apiKey":"k","senderId":"2"}"""
        lostProbes = 1
        val model = everyday()
        model.await<UiState.SignedIn> { it.push == PushStatus.OFF && !it.loading }
        model.enablePush()
        assertEquals("Eingeschaltet. Eine Probenachricht ist unterwegs.", model.await<UiState.SignedIn> { it.notice != null }.notice)
        assertEquals(2, seen.count { it.startsWith("PUT /api/app/push") })
        model.noticeShown()

        lostProbes = 9
        model.enablePush()
        assertTrue(model.await<UiState.SignedIn> { it.notice != null }.notice!!.contains("ging nicht durch"))
        assertEquals(5, seen.count { it.startsWith("PUT /api/app/push") })

        // Der Server hat die Adresse geloescht: Die offene App meldet sich von selbst neu an.
        pushReady = ""","pushReady":false"""
        withTimeout(5000) { while (seen.count { it.startsWith("PUT /api/app/push") } < 6) { model.lookForNews(); kotlinx.coroutines.delay(20) } }
        assertTrue(seen.last { it.startsWith("PUT /api/app/push") }.contains("\"enable\":false"))
    }

    @Test fun phoneWithoutGoogleIsNotAskedAboutNotifications() = runBlocking {
        push = """{"projectId":"p","appId":"1:2:android:3","apiKey":"k","senderId":"2"}"""
        gate.available = false
        val model = everyday()
        // Der zweite Blick beginnt erst, wenn der erste samt Push-Pruefung fertig ist.
        look(model)
        val state = model.state.value as UiState.SignedIn
        assertTrue(!state.offerPush && state.push == PushStatus.UNAVAILABLE)
    }

    /** Sieht nach Neuem, sobald nichts anderes mehr laedt. */
    private suspend fun look(model: MainViewModel) = withTimeout(5000) {
        val before = seen.count { it.startsWith("GET /api/app/start") }
        while (seen.count { it.startsWith("GET /api/app/start") } == before) { model.lookForNews(); kotlinx.coroutines.delay(20) }
    }

    private fun item(id: String, minute: Int, title: String) = """{"id":"$id","at":"2099-01-04T07:$minute:00.000Z","title":"$title","text":"+1:15 Std. am 02.01.2099","link":"/time"}"""

    @Test fun decisionsAppearWithoutPush() = runBlocking {
        news = ""","news":[${item("n1", 10, "Alt")}],"hours":{"entries":[{"id":"h1","date":"2099-01-02","minutes":75,"reason":"Inventur","status":"PENDING"}]}"""
        val model = everyday()
        assertNull((model.state.value as UiState.SignedIn).news)

        news = ""","news":[${item("n2", 20, "Überstunden genehmigt")},${item("n1", 10, "Alt")}],"hours":{"entries":[{"id":"h1","date":"2099-01-02","minutes":75,"reason":"Inventur","status":"APPROVED"}]}"""
        look(model)
        val state = model.await<UiState.SignedIn> { it.news != null }
        assertEquals("Überstunden genehmigt\n+1:15 Std. am 02.01.2099", state.news)
        assertEquals("APPROVED", state.start!!.hours!!.entries.single().status)
        model.newsShown()

        // Gelesenes faellt weg, Aelteres rueckt nach: beides ist nichts Neues.
        news = ""","news":[${item("n1", 10, "Alt")},${item("n0", 11, "Nachgerückt")}]"""
        look(model)
        model.await<UiState.SignedIn> { it.start!!.news!!.size == 2 && it.start!!.hours == null }
        assertNull((model.state.value as UiState.SignedIn).news)
    }

    @Test fun decisionMadeWhileTheAppWasClosed() = runBlocking {
        news = ""","news":[]"""
        everyday()
        withTimeout(5000) { while ("\"news\"" !in vault.data[Vault.PLAN].orEmpty()) kotlinx.coroutines.delay(20) }
        news = ""","news":[${item("n2", 20, "Abwesenheitsantrag genehmigt")},${item("n1", 10, "Schichtantrag genehmigt")}]"""
        assertEquals("Abwesenheitsantrag genehmigt\n+1:15 Std. am 02.01.2099\n\nUnd 1 weitere Neuigkeit", model().await<UiState.SignedIn> { it.news != null }.news)
    }

    @Test fun tappedNotificationIsNotRepeated() = runBlocking {
        news = ""","news":[]"""
        val model = everyday()
        news = ""","news":[${item("n2", 20, "Überstunden genehmigt")}]"""
        model.alreadyRead("Überstunden genehmigt", "+1:15 Std. am 02.01.2099")
        look(model)
        model.await<UiState.SignedIn> { it.start!!.news!!.size == 1 }
        assertNull((model.state.value as UiState.SignedIn).news)

        // Das naechste Mal ist es wieder etwas Neues.
        news = ""","news":[${item("n3", 30, "Überstunden genehmigt")},${item("n2", 20, "Überstunden genehmigt")}]"""
        look(model)
        assertEquals("Überstunden genehmigt\n+1:15 Std. am 02.01.2099", model.await<UiState.SignedIn> { it.news != null }.news)
    }

    @Test fun tappedNotificationEndsTheWaitingHint() = runBlocking {
        news = ""","news":[]"""
        val model = everyday()
        news = ""","news":[${item("n2", 20, "Überstunden genehmigt")},${item("n1", 10, "Schichtantrag genehmigt")}]"""
        look(model)
        model.await<UiState.SignedIn> { it.news != null }
        model.alreadyRead("Überstunden genehmigt", "+1:15 Std. am 02.01.2099")
        assertEquals("Schichtantrag genehmigt\n+1:15 Std. am 02.01.2099", (model.state.value as UiState.SignedIn).news)
        model.alreadyRead("Schichtantrag genehmigt", "+1:15 Std. am 02.01.2099")
        assertNull((model.state.value as UiState.SignedIn).news)
        // Auch das naechste Laden holt sie nicht zurueck.
        look(model)
        look(model)
        assertNull((model.state.value as UiState.SignedIn).news)
    }

    @Test fun nextPersonSeesNoHintsOfThePrevious() = runBlocking {
        news = ""","news":[]"""
        val model = everyday()
        news = ""","news":[${item("n2", 20, "Überstunden genehmigt")}]"""
        look(model)
        model.await<UiState.SignedIn> { it.news != null }
        model.logout()
        model.await<UiState.SignedOut> { !it.busy }
        news = ""","news":[]"""
        model.login(web.url("/").toString(), "eva@example.org", "pw")
        assertNull(model.await<UiState.SignedIn> { it.start != null && !it.loading }.news)
    }

    @Test fun lookingForNewsIsQuiet() = runBlocking {
        val model = everyday()
        model.show(Tab.ABSENCES)
        model.await<UiState.SignedIn> { it.absences != null }
        refuse = "/api/app/" to 500
        look(model)
        kotlinx.coroutines.delay(300)
        val state = model.state.value as UiState.SignedIn
        assertTrue(state.problem == null && state.absencesProblem == null && !state.loading && state.start != null)
    }

    /** Gegen einen echten Server, wenn DIENSTPLAN_URL, _EMAIL und _PASSWORD gesetzt sind. */
    @Test fun realServer() = runBlocking {
        val url = System.getenv("DIENSTPLAN_URL")
        org.junit.Assume.assumeTrue(url != null)
        val model = model()
        model.await<UiState.SignedOut> { true }
        model.login(url!!, System.getenv("DIENSTPLAN_EMAIL"), System.getenv("DIENSTPLAN_PASSWORD"))
        val state = model.await<UiState.SignedIn> { it.start != null && !it.loading }
        println("ECHT: " + state.start)
        val open = state.start!!.shifts.first { !it.confirmed }
        model.confirm(open.id)
        model.await<UiState.SignedIn> { it.notice == "Schicht bestätigt" }
        model.refresh()
        model.await<UiState.SignedIn> { s -> !s.loading && s.start!!.shifts.first { it.id == open.id }.confirmed }
        model.logout()
        assertNull(model.await<UiState.SignedOut> { !it.busy }.message)
    }
}
