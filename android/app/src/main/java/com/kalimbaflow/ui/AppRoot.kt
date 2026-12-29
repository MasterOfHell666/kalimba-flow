package com.kalimbaflow.ui

import android.content.ClipboardManager
import android.net.Uri
import android.util.Log
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import com.kalimbaflow.KalimbaApp
import com.kalimbaflow.R
import com.kalimbaflow.core.SongFormatException
import com.kalimbaflow.core.songFromAnswer
import com.kalimbaflow.data.SongRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import java.io.IOException

private const val LIBRARY = "library"
private const val SONG = "song:"
private const val CONVERTER = "converter"

/** Language for note names (solfege): the app's current locale. */
@Composable
fun currentLang(): String = if (LocalConfiguration.current.locales[0].language == "ru") "ru" else "en"

@Composable
fun AppRoot(app: KalimbaApp, incoming: List<Uri>, onIncomingHandled: () -> Unit) {
    var route by rememberSaveable { mutableStateOf(LIBRARY) }
    var adding by rememberSaveable { mutableStateOf(false) }
    var searching by rememberSaveable { mutableStateOf(false) }
    var showSettings by rememberSaveable { mutableStateOf(false) }
    // Kept here rather than in the library screen, so it survives opening a song and coming back.
    var searchQuery by rememberSaveable { mutableStateOf("") }
    var favoritesOnly by rememberSaveable { mutableStateOf(false) }
    var ownOnly by rememberSaveable { mutableStateOf(false) }
    var libraryVersion by remember { mutableIntStateOf(0) }
    // The dialog: its title and text.
    var importError by remember { mutableStateOf<Pair<String, String>?>(null) }
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    /** Why a file wasn't imported: the message and the detail for it, or null for an unexpected exception. */
    fun failure(e: Exception): Pair<Int, String>? = when (e) {
        is SongFormatException -> R.string.import_failed_message to (e.message ?: "")
        is SongRepository.FileTooLargeException ->
            R.string.import_read_failed to context.getString(R.string.file_too_large, SongRepository.MAX_MB)
        is IOException, is SecurityException -> R.string.import_read_failed to (e.message ?: "")
        else -> null
    }

    suspend fun openAdded(song: SongRepository.ImportResult) {
        route = SONG + song.id
        val message = if (song.replaced) R.string.song_updated else R.string.song_added
        snackbar.showSnackbar(context.getString(message, song.title))
    }

    /** Adds the song copied from the AI's answer and opens it. */
    suspend fun pasteSong() {
        val copied = context.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.coerceToText(context)
        try {
            val result = withContext(Dispatchers.IO) { app.songs.import(songFromAnswer(copied.toString())) }
            searching = false
            openAdded(result)
        } catch (e: SongFormatException) {
            importError = context.getString(R.string.paste_failed) to context.getString(R.string.paste_failed_message, e.message ?: "")
        }
    }

    /** One file opens right away; several stay in the library with a summary. */
    suspend fun import(uris: List<Uri>) {
        var added = 0
        var updated = 0
        var last: SongRepository.ImportResult? = null
        val failed = mutableListOf<String>()
        for (uri in uris) {
            try {
                val result = withContext(Dispatchers.IO) { app.songs.import(uri) }
                if (result.replaced) updated++ else added++
                last = result
            } catch (e: Exception) {
                val (message, detail) = failure(e) ?: throw e
                if (uris.size == 1) {
                    importError = context.getString(R.string.import_failed) to context.getString(message, detail)
                    return
                }
                val name = withContext(Dispatchers.IO) { app.songs.displayName(uri) }
                failed += "$name: ${context.getString(message, detail).replace("\n\n", " ")}"
            }
        }
        libraryVersion++
        if (uris.size == 1 && last != null) {
            openAdded(last)
        } else if (failed.isNotEmpty()) {
            importError = context.getString(R.string.import_some_failed) to
                context.getString(R.string.import_some_failed_message, added, updated, failed.joinToString("\n\n"))
        } else {
            snackbar.showSnackbar(context.getString(R.string.songs_imported, added, updated))
        }
    }

    LaunchedEffect(incoming) {
        if (incoming.isNotEmpty()) {
            import(incoming)
            onIncomingHandled()
        }
    }
    // Without a connection, the next start tries again.
    LaunchedEffect(Unit) {
        try {
            if (withContext(Dispatchers.IO) { app.songs.installPublished() }) libraryVersion++
        } catch (e: IOException) {
            Log.w("KalimbaFlow", "published songs", e)
        } catch (e: SerializationException) { // a mistake in the site's list must not stop the app
            Log.w("KalimbaFlow", "published songs", e)
        }
    }
    // Any type: messengers and file managers label .json files differently; the content is validated anyway.
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isNotEmpty()) scope.launch { import(uris) }
    }

    BackHandler(enabled = route != LIBRARY) { route = LIBRARY }

    // A Surface, not a plain background: it also sets the content color for texts and icons.
    Surface(color = MaterialTheme.colorScheme.background, modifier = Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.displayCutout)) {
            if (route.startsWith(SONG)) {
                key(route) {
                    SongScreen(
                        app = app,
                        songId = route.removePrefix(SONG),
                        onBack = { route = LIBRARY },
                    )
                }
            } else if (route == CONVERTER) {
                ConverterScreen(
                    app = app,
                    onBack = { route = LIBRARY },
                    onOpenSong = { route = SONG + it },
                    onFailed = { reason ->
                        route = LIBRARY
                        importError = context.getString(R.string.converter_failed) to context.getString(R.string.converter_failed_message, reason)
                    },
                )
            } else {
                LibraryScreen(
                    app = app,
                    version = libraryVersion,
                    query = searchQuery,
                    onQueryChange = { searchQuery = it },
                    favoritesOnly = favoritesOnly,
                    onFavoritesOnlyChange = { favoritesOnly = it },
                    ownOnly = ownOnly,
                    onOwnOnlyChange = { ownOnly = it },
                    onOpen = { route = SONG + it },
                    onAdd = { adding = true },
                    onSettings = { showSettings = true },
                    onChanged = { libraryVersion++ },
                )
            }
            SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
        }
    }

    if (showSettings) {
        SettingsDialog(app.settings, onDismiss = { showSettings = false }, instruments = app.catalog.instruments)
    }

    if (adding) {
        AddSongDialog(
            onFile = { picker.launch(arrayOf("*/*")) },
            onSearch = { searching = true },
            onConvert = { route = CONVERTER },
            onDismiss = { adding = false },
        )
    }
    if (searching) SearchSongDialog(app, onPaste = { scope.launch { pasteSong() } }, onDismiss = { searching = false })

    importError?.let { (title, text) ->
        AlertDialog(
            onDismissRequest = { importError = null },
            title = { Text(title) },
            // A long list of failed files scrolls.
            text = { Text(text, Modifier.verticalScroll(rememberScrollState())) },
            confirmButton = { TextButton(onClick = { importError = null }) { Text(stringResource(R.string.ok)) } },
        )
    }
}
