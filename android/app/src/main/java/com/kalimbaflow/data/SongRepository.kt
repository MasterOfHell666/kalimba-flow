package com.kalimbaflow.data

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.kalimbaflow.core.Catalog
import com.kalimbaflow.core.LoadedSong
import com.kalimbaflow.core.Song
import com.kalimbaflow.core.SongFormatException
import com.kalimbaflow.core.parseSong
import com.kalimbaflow.core.toJson
import java.io.File

/** Songs imported into the app: one validated .kalimba.json file each, in the app's private storage. */
class SongRepository(private val context: Context, private val catalog: Catalog) {
    private val dir = File(context.filesDir, "songs").apply { mkdirs() }

    /** What the library knows of a song besides its file: when it was added, whether it is a favorite. */
    private val meta = context.getSharedPreferences("library", Context.MODE_PRIVATE)

    /** Ids of the favorite songs, observable by Compose. */
    var favorites: Set<String> by mutableStateOf(meta.getStringSet(FAVORITES, null).orEmpty())
        private set

    /**
     * [song] is null when the stored file no longer parses (e.g. after a catalog change); [error] says why.
     * [added] is when the song was first imported, in epoch milliseconds: an updated song keeps its date.
     */
    class Entry(val id: String, val song: LoadedSong?, val error: String?, val added: Long)

    class ImportResult(val id: String, val title: String, val replaced: Boolean)

    class FileTooLargeException : Exception()

    fun list(): List<Entry> = dir.listFiles { f -> f.name.endsWith(EXTENSION) }.orEmpty()
        .map { file ->
            val added = addedAt(file)
            try {
                Entry(file.name, parseSong(file.readText(), catalog), null, added)
            } catch (e: SongFormatException) {
                Entry(file.name, null, e.message, added)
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
        if (!replaced) meta.edit().putLong(ADDED + file.name, System.currentTimeMillis()).apply()
        return ImportResult(file.name, song.title, replaced)
    }

    /** Stores a song edited in the app over its file. */
    fun save(id: String, song: Song) {
        File(dir, id).writeText(song.toJson())
    }

    fun delete(id: String) {
        File(dir, id).delete()
        meta.edit().remove(ADDED + id).apply()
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

    private fun fileName(title: String): String {
        val safe = title.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trim().take(80).ifEmpty { "song" }
        return safe + EXTENSION
    }

    companion object {
        const val EXTENSION = ".kalimba.json"
        private const val ADDED = "added."
        private const val FAVORITES = "favorites"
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
