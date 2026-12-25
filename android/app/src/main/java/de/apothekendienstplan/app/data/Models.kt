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
) {
    val day: LocalDate get() = LocalDate.parse(date)
    val end: LocalDateTime get() = LocalDateTime.of(if (endsNextDay) day.plusDays(1) else day, LocalTime.parse(to))
}

@Serializable
data class Start(
    val firstName: String,
    val lastName: String = "",
    val organization: String,
    val shifts: List<Shift> = emptyList(),
) {
    /** Ohne Netz koennen gespeicherte Schichten schon vorbei sein. */
    fun upcoming(now: LocalDateTime): List<Shift> = shifts.filter { it.end.isAfter(now) }
}

@Serializable
data class Session(val server: String, val token: String)

/** Zuletzt geladener Plan mit Zeitpunkt. */
@Serializable
data class Cached(val start: Start, val loadedAt: Long)
