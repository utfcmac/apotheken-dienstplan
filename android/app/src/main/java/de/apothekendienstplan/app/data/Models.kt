package de.apothekendienstplan.app.data

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

/** Dienstzeiten sind immer Ortszeit der Apotheke, auch wenn das Handy woanders ist. */
val BERLIN: ZoneId = ZoneId.of("Europe/Berlin")

/** Neue Felder des Servers stoeren aeltere Apps nicht. */
val AppJson = Json { ignoreUnknownKeys = true; explicitNulls = false }

@Serializable
data class Branch(val name: String, val address: String? = null, val meetingPoint: String? = null)

/** Eigenes Tauschangebot. [taken]: Jemand moechte uebernehmen, die Leitung entscheidet noch. */
@Serializable
data class Swap(val id: String, val taken: Boolean = false)

@Serializable
data class Shift(
    val id: String,
    val date: String,
    val from: String,
    val to: String,
    val endsNextDay: Boolean = false,
    val nightDuty: Boolean = false,
    val title: String? = null,
    val notes: String? = null,
    val branch: Branch? = null,
    val confirmed: Boolean = false,
    val swap: Swap? = null,
    /** An dem Tag abwesend gemeldet. */
    val unavailable: Boolean = false,
) {
    val day: LocalDate get() = LocalDate.parse(date)
    val start: LocalDateTime get() = LocalDateTime.of(day, LocalTime.parse(from))
    val end: LocalDateTime get() = LocalDateTime.of(if (endsNextDay) day.plusDays(1) else day, LocalTime.parse(to))
}

/** Frage der Planung: „Kannst du einspringen?“ */
@Serializable
data class Offer(
    val id: String,
    val date: String,
    val from: String,
    val to: String,
    val endsNextDay: Boolean = false,
    val nightDuty: Boolean = false,
    val title: String? = null,
    val branch: Branch? = null,
    /** Eigene Angabe, nach der die Person zu dieser Zeit nicht da ist. */
    val hint: String? = null,
) {
    val day: LocalDate get() = LocalDate.parse(date)
    val start: LocalDateTime get() = LocalDateTime.of(day, LocalTime.parse(from))
}

/** Laufende Stempeluhr zum Zeitpunkt des Ladens. */
@Serializable
data class Clock(val date: String, val from: String, val paused: Boolean = false, val workedSeconds: Long = 0, val breakSeconds: Long = 0) {
    val day: LocalDate get() = LocalDate.parse(date)
    fun worked(sinceLoaded: Long): Long = workedSeconds + if (paused) 0 else sinceLoaded.coerceAtLeast(0)
    fun pause(sinceLoaded: Long): Long = breakSeconds + if (paused) sinceLoaded.coerceAtLeast(0) else 0
}

/** Oeffentliche Angaben zu Firebase, vom eigenen Server geliefert. */
@Serializable
data class PushConfig(val projectId: String, val appId: String, val apiKey: String, val senderId: String)

@Serializable
data class Category(val id: String, val name: String, val vacation: Boolean = false)

@Serializable
data class Absence(val id: String, val from: String, val to: String, val category: String, val status: String, val note: String? = null) {
    val first: LocalDate get() = LocalDate.parse(from)
    val last: LocalDate get() = LocalDate.parse(to)
}

@Serializable
data class VacationYear(val year: Int, val total: Double, val taken: Int = 0, val requested: Int = 0, val remaining: Double)

@Serializable
data class Absences(val categories: List<Category> = emptyList(), val absences: List<Absence> = emptyList(), val vacation: List<VacationYear> = emptyList())

/** Was ein geplanter Antrag bedeutet: Urlaubssperren, Resturlaub und eigene Eintraege in derselben Zeit. */
@Serializable
data class Impact(val blocked: List<Blocked> = emptyList(), val vacation: List<Cost>? = null, val overlaps: List<Overlap> = emptyList()) {
    @Serializable data class Blocked(val name: String, val from: String, val to: String)
    /** Nur die gemeinsamen Tage. [note]: was das fuer den Urlaub heisst. */
    @Serializable data class Overlap(val name: String, val from: String, val to: String, val pending: Boolean = false, val note: String? = null)
    @Serializable data class Cost(val year: Int, val days: Int, val after: Double)
}

/** Gemeldete Ueberstunden (positiv) oder Minusstunden (negativ). */
@Serializable
data class HourEntry(val id: String, val date: String, val minutes: Int, val reason: String, val status: String) {
    val day: LocalDate get() = LocalDate.parse(date)
}

/** Stundenkonto in Betrieben, bei denen der Dienstplan als geleistet gilt. Vor [start] zaehlt nichts; ein aelterer Server nennt ihn nicht. */
@Serializable
data class Hours(val balanceMinutes: Int? = null, val until: String? = null, val entries: List<HourEntry> = emptyList(), val start: String? = null) {
    val firstDay: LocalDate? get() = start?.let(LocalDate::parse)
}

/** Ungelesene Nachricht. [at] ist ein Zeitpunkt in UTC, der sich als Text vergleichen laesst. */
@Serializable
data class NewsItem(val id: String, val at: String, val title: String, val text: String)

@Serializable
data class Start(
    val firstName: String,
    val lastName: String = "",
    val organization: String,
    val shifts: List<Shift> = emptyList(),
    val offers: List<Offer> = emptyList(),
    val clock: Clock? = null,
    /** Fehlt, wenn erfasste Zeiten zaehlen oder der Server das noch nicht kennt. */
    val hours: Hours? = null,
    val push: PushConfig? = null,
    /** Kennt der Server eine Adresse dieses Handys? Fehlt bei einem aelteren Server. */
    val pushReady: Boolean? = null,
    val userId: String = "",
    /** Neueste zuerst; fehlt bei einem aelteren Server. */
    val news: List<NewsItem>? = null,
) {
    fun openOffers(now: LocalDateTime): List<Offer> = offers.filter { it.start.isAfter(now) }

    /** Was seit dem vorigen Stand dazugekommen ist. Ohne vorigen Stand nichts, sonst kaeme beim ersten Oeffnen alles Alte. */
    fun newsSince(before: Start?): List<NewsItem> {
        val known = before?.news ?: return emptyList()
        val newest = known.maxOfOrNull { it.at }
        return news.orEmpty().filter { item -> known.none { it.id == item.id } && (newest == null || item.at >= newest) }
    }

    /** Ohne Netz koennen gespeicherte Schichten schon vorbei sein. */
    fun upcoming(now: LocalDateTime): List<Shift> = shifts.filter { it.end.isAfter(now) }
}

@Serializable
data class Session(val server: String, val token: String)

/** Zuletzt geladener Plan mit Zeitpunkt. */
@Serializable
data class Cached(val start: Start, val loadedAt: Long)

/** Zuletzt geladene Abwesenheiten mit Zeitpunkt. */
@Serializable
data class CachedAbsences(val absences: Absences, val loadedAt: Long)
