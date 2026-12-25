package de.apothekendienstplan.app

import de.apothekendienstplan.app.data.AppJson
import de.apothekendienstplan.app.data.Shift
import de.apothekendienstplan.app.data.Start
import de.apothekendienstplan.app.data.isInLocalNetwork
import de.apothekendienstplan.app.data.serverAddress
import de.apothekendienstplan.app.ui.dayLabel
import de.apothekendienstplan.app.ui.weekLabel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime

class DataTest {
    @Test fun addressIsNormalised() {
        assertEquals("https://plan.example.org", serverAddress(" plan.example.org ", false))
        assertEquals("https://plan.example.org:8443", serverAddress("https://plan.example.org:8443/dashboard?x=1#y", false))
        assertEquals("http://192.168.1.5:3000", serverAddress("http://192.168.1.5:3000/login", true))
    }

    @Test fun unsafeOrBrokenAddressesAreRejected() {
        for (bad in listOf("", "http://plan.example.org", "https://", "ftp://x.org", "https://user:pw@plan.example.org", "mit leerzeichen.de")) assertNull(bad, serverAddress(bad, false))
    }

    @Test fun localServersAreRecognised() {
        for (local in listOf("http://10.0.2.2:17114", "https://192.168.1.20", "https://172.16.0.5", "https://100.64.0.1", "https://[fd00::1]", "https://[fe80::1]", "https://apotheke.local")) assertTrue(local, isInLocalNetwork(local))
        for (other in listOf("https://8.8.8.8", "https://172.32.0.1", "https://100.128.0.1", "https://[2001:db8::1]", "https://127.0.0.1", "kaputt")) assertFalse(other, isInLocalNetwork(other))
    }

    @Test fun nightDutyStaysVisibleUntilItEnds() {
        val duty = Shift("1", "2027-01-09", "08:30", "08:30", endsNextDay = true)
        val start = Start("A", organization = "B", shifts = listOf(duty))
        assertEquals(1, start.upcoming(LocalDateTime.parse("2027-01-10T08:29")).size)
        assertEquals(0, start.upcoming(LocalDateTime.parse("2027-01-10T08:30")).size)
    }

    @Test fun newerServersMayAddFields() {
        val start = AppJson.decodeFromString<Start>("""{"firstName":"A","organization":"B","neu":1,"shifts":[{"id":"1","date":"2027-01-04","from":"08:00","to":"16:00","title":null,"neu":{"x":1}}]}""")
        assertEquals("16:00", start.shifts.single().to)
    }

    @Test fun labels() {
        val today = LocalDate.parse("2026-12-31")
        assertEquals("Heute, Donnerstag, 31. Dezember", dayLabel(today, today))
        assertEquals("Morgen, Freitag, 1. Januar", dayLabel(today.plusDays(1), today))
        assertEquals("Diese Woche", weekLabel(LocalDate.parse("2027-01-03"), today))
        assertEquals("Nächste Woche", weekLabel(LocalDate.parse("2027-01-04"), today))
        assertEquals("KW 2", weekLabel(LocalDate.parse("2027-01-11"), today))
    }
}
