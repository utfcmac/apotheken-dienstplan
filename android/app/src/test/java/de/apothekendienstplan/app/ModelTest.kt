package de.apothekendienstplan.app

import de.apothekendienstplan.app.data.Server
import de.apothekendienstplan.app.data.Vault
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.util.concurrent.ConcurrentHashMap

class MemoryVault : Vault {
    val data = ConcurrentHashMap<String, String>()
    override fun read(name: String) = data[name]
    override fun write(name: String, text: String) { data[name] = text }
    override fun clear() = data.clear()
}

suspend inline fun <reified S : UiState> MainViewModel.await(crossinline ready: (S) -> Boolean): S = withTimeout(15_000) { state.first { it is S && ready(it) } as S }

@RunWith(RobolectricTestRunner::class)
class ModelTest {
    private val web = MockWebServer()
    private val vault = MemoryVault()
    private val plan = """{"firstName":"Max","organization":"Muster-Apotheke","shifts":[{"id":"s1","date":"2099-01-05","from":"08:00","to":"16:00","confirmed":false}]}"""
    private fun answer(body: String, code: Int = 200) = web.enqueue(MockResponse.Builder().code(code).setHeader("Content-Type", "application/json").body(body).build())
    private fun model() = MainViewModel(Server(), vault, allowHttp = true)

    @Before fun open() { Dispatchers.setMain(Dispatchers.Unconfined); web.start() }
    @After fun close() { web.close(); Dispatchers.resetMain() }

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
        model.await<UiState.SignedIn> { it.start!!.shifts.isEmpty() && it.confirming.isEmpty() }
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
