package com.kalimbaflow.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.net.URLDecoder

class SongSearchTest {
    private val catalog = Catalog.parse(File("../../shared/instruments.json").readText())

    @Test
    fun requestHoldsTheNameAnExampleSongAndTheKalimbasNotes() {
        val name = "Tom & Jerry \"100%\" #1"
        for (def in catalog.instruments) {
            for (lang in listOf("ru", "en")) {
                val instrument = catalog.build(def.id, "c-major")!!
                val (address, query) = songSearchUrl(name, instrument, lang).split("&q=")
                assertTrue(address.endsWith("?udm=50"))
                val (request, format, rules) = URLDecoder.decode(query, "UTF-8").split("\n")
                assertTrue(name in request)
                assertFalse(Regex("""\[\d""").containsMatchIn(format))
                val example = parseSong(songFromAnswer(format), catalog).song
                assertEquals(listOf(4, 4), example.timeSignature)
                assertEquals(def.id, example.instrument)
                assertTrue(example.title.startsWith("$name ("))
                assertEquals(instrument.tines.size, Regex("""[A-G]\d=\d+/\d+""").findAll(rules).count())
            }
        }
    }
}
