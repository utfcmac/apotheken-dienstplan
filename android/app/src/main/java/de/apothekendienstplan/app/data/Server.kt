package de.apothekendienstplan.app.data

import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.Inet6Address
import java.net.InetAddress
import java.time.LocalDate
import java.util.concurrent.TimeUnit

/** Antwort des Servers mit Fehlerstatus; [message] ist fuer Menschen gedacht. */
class ServerException(val status: Int, message: String) : Exception(message)

/** Die Anmeldung bei Firebase ist gescheitert. */
class PushException(cause: Throwable) : Exception(cause)

/** Knoepfe der Stempeluhr; die Namen erwartet der Server. */
enum class Stamp { START, PAUSE, RESUME, STOP }

/** Eingegebene Adresse vereinheitlichen; null, wenn sie nicht benutzbar ist. */
fun serverAddress(input: String, allowHttp: Boolean): String? {
    val text = input.trim()
    if (text.isEmpty()) return null
    val url = (if ("://" in text) text else "https://$text").toHttpUrlOrNull() ?: return null
    if (!url.isHttps && !allowHttp) return null
    if (url.username.isNotEmpty() || url.password.isNotEmpty()) return null
    // Kopierte Links enthalten oft noch /login oder /dashboard.
    return url.newBuilder().encodedPath("/").query(null).fragment(null).build().toString().trimEnd('/')
}

/** Steht der Server im eigenen Netz? Dann verlangt Android ab Version 17 eine Erlaubnis. Fragt den Namensdienst, nicht im Hauptthread aufrufen. */
fun isInLocalNetwork(server: String): Boolean {
    val host = server.toHttpUrlOrNull()?.host ?: return false
    if (host.endsWith(".local")) return true
    return runCatching { InetAddress.getAllByName(host).any(::isLocalAddress) }.getOrDefault(false)
}

private fun isLocalAddress(address: InetAddress): Boolean {
    if (address.isSiteLocalAddress || address.isLinkLocalAddress) return true
    val first = address.address[0].toInt() and 0xFF
    val second = address.address[1].toInt() and 0xFF
    // fc00::/7 sind private IPv6-Adressen, 100.64.0.0/10 nutzen manche Anbieter und VPNs.
    return if (address is Inet6Address) first and 0xFE == 0xFC else first == 100 && second in 64..127
}

@Serializable private data class LoginRequest(val email: String, val password: String, val device: String)
@Serializable private data class LoginResponse(val token: String)
@Serializable private data class ShiftRequest(val shiftId: String)
@Serializable private data class SwapRequest(val shiftId: String, val kind: String)
@Serializable private data class SwapResponse(val informed: Int? = null)
@Serializable private data class OfferRequest(val accept: Boolean)
@Serializable private data class StampRequest(val action: String)
@Serializable private data class AbsenceRequest(val userId: String, val categoryId: String, val dateFrom: String, val dateTo: String, val note: String?)
@Serializable private data class HoursRequest(val date: String, val minutes: Int, val reason: String)
@Serializable private data class PushRequest(val token: String, val key: String, val enable: Boolean)
@Serializable private data class TestRequest(val test: Boolean)
@Serializable private data class TestResponse(val thisPhone: Boolean = true)
@Serializable private data class ErrorResponse(val error: String? = null)

class Server(
    private val client: OkHttpClient = OkHttpClient.Builder()
        // Der Schluessel soll nie einer Weiterleitung folgen.
        .followRedirects(false)
        .callTimeout(20, TimeUnit.SECONDS)
        .build(),
) {
    suspend fun login(server: String, email: String, password: String): Session {
        val device = listOf(Build.MANUFACTURER, Build.MODEL).joinToString(" ").trim().take(80)
        val body = AppJson.encodeToString(LoginRequest(email.trim(), password, device))
        return Session(server, AppJson.decodeFromString<LoginResponse>(call(server, "/api/app/login", "POST", null, body)).token)
    }

    suspend fun start(session: Session): Start =
        AppJson.decodeFromString(call(session.server, "/api/app/start", "GET", session.token))

    suspend fun confirm(session: Session, shiftId: String) {
        call(session.server, "/api/bookings", "PATCH", session.token, AppJson.encodeToString(ShiftRequest(shiftId)))
    }

    /** Liefert, wie viele Personen uebernehmen koennten; null bei einem aelteren Server. */
    suspend fun offerSwap(session: Session, shiftId: String): Int? =
        AppJson.decodeFromString<SwapResponse>(call(session.server, "/api/mod-requests", "POST", session.token, AppJson.encodeToString(SwapRequest(shiftId, "SWAP")))).informed

    suspend fun withdrawSwap(session: Session, id: String) {
        call(session.server, "/api/mod-requests/$id", "DELETE", session.token)
    }

    suspend fun answer(session: Session, offerId: String, accept: Boolean) {
        call(session.server, "/api/offers/$offerId", "PATCH", session.token, AppJson.encodeToString(OfferRequest(accept)))
    }

    suspend fun stamp(session: Session, stamp: Stamp) {
        call(session.server, "/api/time/watch", "POST", session.token, AppJson.encodeToString(StampRequest(stamp.name)))
    }

    suspend fun absences(session: Session): Absences =
        AppJson.decodeFromString(call(session.server, "/api/app/absences", "GET", session.token))

    suspend fun impact(session: Session, userId: String, from: LocalDate, to: LocalDate, categoryId: String): Impact =
        AppJson.decodeFromString(call(session.server, "/api/absences/impact?userId=$userId&from=$from&to=$to&categoryId=$categoryId", "GET", session.token))

    suspend fun requestAbsence(session: Session, userId: String, from: LocalDate, to: LocalDate, categoryId: String, note: String) {
        call(session.server, "/api/absences", "POST", session.token, AppJson.encodeToString(AbsenceRequest(userId, categoryId, "$from", "$to", note.trim().ifEmpty { null })))
    }

    suspend fun withdrawAbsence(session: Session, id: String) {
        call(session.server, "/api/absences/$id", "DELETE", session.token)
    }

    suspend fun reportHours(session: Session, day: LocalDate, minutes: Int, reason: String) {
        call(session.server, "/api/balance-entries", "POST", session.token, AppJson.encodeToString(HoursRequest("$day", minutes, reason.trim())))
    }

    suspend fun withdrawHours(session: Session, id: String) {
        call(session.server, "/api/balance-entries/$id", "DELETE", session.token)
    }

    suspend fun registerPush(session: Session, address: String, key: String, enable: Boolean) {
        call(session.server, "/api/app/push", "PUT", session.token, AppJson.encodeToString(PushRequest(address, key, enable)))
    }

    suspend fun removePush(session: Session) {
        call(session.server, "/api/app/push", "DELETE", session.token)
    }

    /** Hat Google die Probe fuer dieses Handy angenommen? Ein aelterer Server sagt es nicht. */
    suspend fun testPush(session: Session): Boolean =
        AppJson.decodeFromString<TestResponse>(call(session.server, "/api/me/notifications", "POST", session.token, AppJson.encodeToString(TestRequest(true)))).thisPhone

    suspend fun logout(session: Session) {
        call(session.server, "/api/app/session", "DELETE", session.token)
    }

    private suspend fun call(server: String, path: String, method: String, token: String?, json: String? = null): String = withContext(Dispatchers.IO) {
        val body: RequestBody? = json?.toRequestBody(JSON)
        val request = Request.Builder().url(server + path).method(method, body)
            .header("Accept", "application/json")
            .apply { if (token != null) header("Authorization", "Bearer $token") }
            .build()
        client.newCall(request).execute().use { response ->
            val text = response.body.string()
            val isJson = response.header("Content-Type").orEmpty().startsWith("application/json")
            if (response.isSuccessful && isJson) return@use text
            val message = if (isJson) runCatching { AppJson.decodeFromString<ErrorResponse>(text).error }.getOrNull() else null
            throw ServerException(if (response.isSuccessful) 0 else response.code, message ?: "Unter dieser Adresse antwortet kein Dienstplan.")
        }
    }

    private companion object { val JSON = "application/json".toMediaType() }
}

/** Verstaendlicher Text zu einem Fehler. */
fun explain(error: Throwable): String = when (error) {
    is ServerException -> error.message!!
    is PushException -> "Google hat dieses Handy nicht angemeldet. Benachrichtigungen brauchen Internet und die Google-Play-Dienste."
    is javax.net.ssl.SSLException -> "Die Verbindung ist nicht sicher: Das Zertifikat des Servers ist ungültig."
    is IOException -> "Keine Verbindung zum Server. Prüfe Internet und Adresse."
    else -> "Die Antwort des Servers ist unverständlich. Ist die App aktuell?"
}
