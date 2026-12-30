package com.kalimbaflow.data

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.kalimbaflow.core.Catalog
import com.kalimbaflow.core.LoadedSong
import com.kalimbaflow.core.Song
import com.kalimbaflow.core.SongFormatException
import com.kalimbaflow.core.parseSong
import com.kalimbaflow.core.toJson
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Songs imported into the app: one validated .kalimba.json file each, in the app's private storage. */
class SongRepository(private val context: Context, private val catalog: Catalog) {
    private val dir = File(context.filesDir, "songs").apply { mkdirs() }

    /**
     * What the library knows of a song besides its file: when it was added, whether it is a favorite,
     * and, while the user hasn't changed a song published with the site, the hash of that song.
     */
    private val meta = context.getSharedPreferences("library", Context.MODE_PRIVATE)

    /** Ids of the favorite songs, observable by Compose. */
    var favorites: Set<String> by mutableStateOf(meta.getStringSet(FAVORITES, null).orEmpty())
        private set

    /** Songs of the site being downloaded: [done] of [total], which is null until the site's list is there. */
    class Download(val done: Int, val total: Int?)

    /** The download [installPublished] is busy with, observable by Compose; null when there is none. */
    var download: Download? by mutableStateOf(null)
        private set

    /** Grows when [installPublished] has stored songs, observable by Compose: [list] has more to show. */
    var publishedVersion by mutableIntStateOf(0)
        private set

    /**
     * [song] is null when the stored file no longer parses (e.g. after a catalog change); [error] says why.
     * [added] is when the song was first imported, in epoch milliseconds: an updated song keeps its date.
     * [own] is false for the site's songs the user hasn't changed.
     */
    class Entry(val id: String, val song: LoadedSong?, val error: String?, val added: Long, val own: Boolean)

    class ImportResult(val id: String, val title: String, val replaced: Boolean)

    class FileTooLargeException : Exception()

    fun list(): List<Entry> = dir.listFiles { f -> f.name.endsWith(EXTENSION) }.orEmpty()
        .map { file ->
            val added = addedAt(file)
            val own = !meta.contains(PUBLISHED + file.name)
            try {
                Entry(file.name, parseSong(file.readText(), catalog), null, added, own)
            } catch (e: SongFormatException) {
                Entry(file.name, null, e.message, added, own)
            }
        }

    /**
     * The date stored at import. Songs imported before dates were kept get the file's date, stored
     * once: the file's own date changes when the song is updated or edited.
     */
    private fun addedAt(file: File): Long {
        val key = ADDED + file.name
        if (meta.contains(key)) return meta.getLong(key, 0)
        return file.lastModified().also { meta.edit().putLong(key, it).apply() }
    }

    fun load(id: String): LoadedSong = parseSong(File(dir, id).readText(), catalog)

    /**
     * Validates and stores a song. A song with the same title replaces the stored one: a corrected
     * tab sent again updates the song instead of adding a copy.
     */
    fun import(uri: Uri): ImportResult {
        val bytes = context.contentResolver.openInputStream(uri)?.use { input ->
            val data = input.readNBytesCompat(MAX_BYTES + 1)
            if (data.size > MAX_BYTES) throw FileTooLargeException()
            data
        } ?: throw SongFormatException("the file can't be read")
        return import(bytes.toString(Charsets.UTF_8))
    }

    /** The file name the picker or the sharing app shows, to name a file that failed to import. */
    fun displayName(uri: Uri): String {
        // Called after a failed import: if access was denied, the query throws as well.
        val name = runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        }.getOrNull()
        return name ?: uri.lastPathSegment ?: uri.toString()
    }

    fun import(text: String): ImportResult {
        val song = parseSong(text, catalog).song
        val file = File(dir, fileName(song.title))
        val replaced = file.exists()
        file.writeText(text)
        meta.edit().apply {
            if (!replaced) putLong(ADDED + file.name, System.currentTimeMillis())
            remove(PUBLISHED + file.name)
        }.apply()
        return ImportResult(file.name, song.title, replaced)
    }

    /** Stores a song edited in the app over its file; from now on it is the user's, not the published one. */
    fun save(id: String, song: Song) {
        File(dir, id).writeText(song.toJson())
        meta.edit().remove(PUBLISHED + id).apply()
    }

    fun delete(id: String) {
        File(dir, id).delete()
        meta.edit().remove(ADDED + id).remove(PUBLISHED + id).apply()
        setFavorite(id, false)
    }

    fun setFavorite(id: String, on: Boolean) {
        favorites = if (on) favorites + id else favorites - id
        meta.edit().putStringSet(FAVORITES, favorites).apply()
    }

    /** The example from shared/examples, once, so a fresh install has something to open. */
    fun installExamplesOnce() {
        val prefs = context.getSharedPreferences("songs", Context.MODE_PRIVATE)
        if (prefs.getBoolean("examples_installed", false)) return
        context.assets.list("examples").orEmpty().filter { it.endsWith(EXTENSION) }.forEach { name ->
            import(context.assets.open("examples/$name").bufferedReader().use { it.readText() })
        }
        prefs.edit().putBoolean("examples_installed", true).apply()
    }

    /** A song of the site's songs/index.json: its file there, its id in the library, the hash of its text. */
    @Serializable
    private class PublishedSong(val file: String, val id: String, val hash: String)

    /**
     * Brings the songs published with the site into the library: the new ones, and new versions of
     * those the user hasn't changed. The user's own song with the same title stays, a deleted one
     * doesn't come back. [download] tells how far it is.
     */
    @Synchronized
    fun installPublished() {
        var stored = 0
        try {
            val had = meta.getStringSet(HAD_PUBLISHED, null).orEmpty().toMutableSet()
            // Only the very first time: later the list alone is no download worth showing.
            if (had.isEmpty()) download = Download(0, null)
            val songs = Json.decodeFromString<List<PublishedSong>>(fetchText("songs/index.json"))
            val total = songs.count { isWanted(it, had) }
            if (total > 0) download = Download(0, total)
            for (song in songs) {
                // Checked again: the user may have added a song with this title while the others were downloaded.
                if (isWanted(song, had)) {
                    installPublished(song)
                    stored++
                    download = Download(stored, total)
                }
                // A new set each time: the preferences keep the one they are given.
                if (had.add(song.id)) meta.edit().putStringSet(HAD_PUBLISHED, had.toSet()).apply()
            }
        } finally {
            // Also after a failure: the songs downloaded before it are in the library.
            if (stored > 0) publishedVersion++
            download = null
        }
    }

    /** Whether the song is new to the library, which [had] the given ones, or a new version of one the user hasn't changed. */
    private fun isWanted(song: PublishedSong, had: Set<String>): Boolean {
        if (!File(dir, song.id).exists()) return song.id !in had
        val published = meta.getString(PUBLISHED + song.id, null)
        return published != null && published != song.hash
    }

    private fun installPublished(song: PublishedSong) {
        val file = File(dir, song.id)
        val isNew = !file.exists()
        // The hash in the address: a copy cached on the way would be stored as the new version.
        val text = fetchText("songs/${Uri.encode(song.file)}?v=${song.hash}")
        // Renamed when whole: a song cut short by the app's end would stay damaged, taken for the user's.
        val temporary = File(dir, song.id + ".tmp")
        temporary.writeText(text)
        if (!temporary.renameTo(file)) throw IOException("can't write ${file.name}")
        meta.edit().apply {
            if (isNew) putLong(ADDED + song.id, System.currentTimeMillis())
            putString(PUBLISHED + song.id, song.hash)
        }.apply()
    }

    private fun fetchText(path: String): String {
        val connection = URL(SITE + path).openConnection() as HttpURLConnection
        connection.connectTimeout = TIMEOUT_MS
        connection.readTimeout = TIMEOUT_MS
        try {
            if (connection.responseCode != HttpURLConnection.HTTP_OK) throw IOException("$path: HTTP ${connection.responseCode}")
            return connection.inputStream.bufferedReader().use { it.readText() }
        } finally {
            connection.disconnect()
        }
    }

    private fun fileName(title: String): String {
        val safe = title.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trim().take(80).ifEmpty { "song" }
        return safe + EXTENSION
    }

    companion object {
        /** The web version: its published songs and its MIDI converter. */
        const val SITE = "https://kalimba-flow.ru/"
        private const val TIMEOUT_MS = 15_000
        const val EXTENSION = ".kalimba.json"
        private const val ADDED = "added."
        private const val FAVORITES = "favorites"
        private const val PUBLISHED = "published."

        /** Ids of the published songs this library has had: one the user deleted doesn't come back. */
        private const val HAD_PUBLISHED = "hadPublished"
        const val MAX_MB = 5
        private const val MAX_BYTES = MAX_MB * 1024 * 1024
    }
}

/** InputStream.readNBytes appeared only in API 33. */
private fun java.io.InputStream.readNBytesCompat(limit: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    while (out.size() < limit) {
        val read = read(buffer, 0, minOf(buffer.size, limit - out.size()))
        if (read < 0) break
        out.write(buffer, 0, read)
    }
    return out.toByteArray()
}
