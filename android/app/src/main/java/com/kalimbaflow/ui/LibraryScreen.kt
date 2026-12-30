package com.kalimbaflow.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.IconToggleButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Icon
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.kalimbaflow.KalimbaApp
import com.kalimbaflow.R
import com.kalimbaflow.core.LoadedSong
import com.kalimbaflow.data.SongRepository
import com.kalimbaflow.data.SongSort
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.text.DateFormat
import java.util.Date

@Composable
fun LibraryScreen(
    app: KalimbaApp,
    version: Int,
    query: String,
    onQueryChange: (String) -> Unit,
    favoritesOnly: Boolean,
    onFavoritesOnlyChange: (Boolean) -> Unit,
    ownOnly: Boolean,
    onOwnOnlyChange: (Boolean) -> Unit,
    onOpen: (String) -> Unit,
    onAdd: () -> Unit,
    onSettings: () -> Unit,
    onChanged: () -> Unit,
) {
    val entries by produceState<List<SongRepository.Entry>?>(null, version, app.songs.publishedVersion) {
        value = withContext(Dispatchers.IO) { app.songs.list() }
    }
    var toDelete by remember { mutableStateOf<SongRepository.Entry?>(null) }
    var choosingSort by remember { mutableStateOf(false) }
    val lang = currentLang()
    val favorites = app.songs.favorites
    val sort = app.settings.songSort

    BoxWithConstraints(Modifier.fillMaxSize()) {
        // On a narrow screen (a folded phone, portrait) the search gets a row of its own.
        val narrow = maxWidth < 600.dp
        Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 8.dp)) {
            val search = @Composable { modifier: Modifier ->
                OutlinedTextField(
                    value = query,
                    onValueChange = onQueryChange,
                    placeholder = { Text(stringResource(R.string.search_hint), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                    trailingIcon = if (query.isEmpty()) null else {
                        { IconButton(onClick = { onQueryChange("") }) { Icon(Icons.Filled.Close, stringResource(R.string.search_clear)) } }
                    },
                    singleLine = true,
                    shape = MaterialTheme.shapes.extraLarge,
                    modifier = modifier,
                )
            }
            val add = @Composable {
                FilledIconButton(onClick = onAdd) { Icon(Icons.Filled.Add, stringResource(R.string.add_song)) }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.songs), style = MaterialTheme.typography.headlineMedium)
                if (narrow) {
                    Spacer(Modifier.weight(1f))
                } else {
                    search(Modifier.weight(1f).padding(horizontal = 16.dp))
                }
                IconButton(onClick = { choosingSort = true }) { Icon(SortIcon, stringResource(R.string.sort)) }
                IconToggleButton(checked = favoritesOnly, onCheckedChange = onFavoritesOnlyChange) {
                    Icon(if (favoritesOnly) StarIcon else StarOutlineIcon, stringResource(R.string.favorites_only))
                }
                IconToggleButton(checked = ownOnly, onCheckedChange = onOwnOnlyChange) {
                    Icon(if (ownOnly) PersonIcon else PersonOutlineIcon, stringResource(R.string.own_only))
                }
                if (!narrow) add()
                IconButton(onClick = onSettings) { Icon(Icons.Filled.Settings, stringResource(R.string.settings)) }
            }
            if (narrow) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 4.dp)) {
                    search(Modifier.weight(1f).padding(end = 8.dp))
                    add() // the title and all five buttons don't fit in one row
                }
            }

            val download = app.songs.download
            if (download != null) DownloadProgress(download)

            val all = entries ?: return@Column
            if (all.isEmpty() && download != null) return@Column // not "no songs yet": they are on the way
            val list = remember(all, query, favoritesOnly, favorites, ownOnly, sort) {
                all.filter { it.matches(query) && (!favoritesOnly || it.id in favorites) && (!ownOnly || it.own) }
                    .sortedWith(sort.comparator())
            }
            if (list.isEmpty()) {
                Text(
                    stringResource(
                        when {
                            all.isEmpty() -> R.string.library_empty
                            favoritesOnly && all.none { it.id in favorites } -> R.string.favorites_empty
                            ownOnly && all.none { it.own } -> R.string.own_empty
                            else -> R.string.search_nothing
                        },
                    ),
                    style = MaterialTheme.typography.bodyLarge,
                    modifier = Modifier.padding(top = 24.dp),
                )
            } else {
                LazyColumn(Modifier.padding(top = 8.dp)) {
                    itemsIndexed(list, key = { _, entry -> entry.id }) { index, entry ->
                        if (index > 0) HorizontalDivider()
                        SongRow(
                            app, entry, lang,
                            favorite = entry.id in favorites,
                            onOpen = { onOpen(entry.id) },
                            onFavoriteChange = { app.songs.setFavorite(entry.id, it) },
                            onDelete = { toDelete = entry },
                        )
                    }
                }
            }
        }
    }

    if (choosingSort) {
        AlertDialog(
            onDismissRequest = { choosingSort = false },
            title = { Text(stringResource(R.string.sort)) },
            text = {
                Column {
                    listOf(
                        SongSort.TITLE to R.string.sort_title,
                        SongSort.ADDED to R.string.sort_added,
                        SongSort.DURATION to R.string.sort_duration,
                        SongSort.ARTIST to R.string.sort_artist,
                    ).forEach { (option, label) ->
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .fillMaxWidth()
                                .selectable(selected = sort == option, role = Role.RadioButton) {
                                    app.settings.updateSongSort(option)
                                    choosingSort = false
                                }
                                .padding(vertical = 4.dp),
                        ) {
                            RadioButton(selected = sort == option, onClick = null)
                            Text(stringResource(label), style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(start = 16.dp))
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { choosingSort = false }) { Text(stringResource(R.string.cancel)) } },
        )
    }

    toDelete?.let { entry ->
        val title = entry.song?.song?.title ?: entry.id
        AlertDialog(
            onDismissRequest = { toDelete = null },
            title = { Text(stringResource(R.string.delete_title)) },
            text = { Text(stringResource(R.string.delete_message, title)) },
            confirmButton = {
                TextButton(onClick = {
                    app.songs.delete(entry.id)
                    toDelete = null
                    onChanged()
                }) { Text(stringResource(R.string.delete)) }
            },
            dismissButton = { TextButton(onClick = { toDelete = null }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}

/** How far the download of the site's songs is. */
@Composable
private fun DownloadProgress(download: SongRepository.Download) {
    val total = download.total
    Text(
        if (total == null) stringResource(R.string.downloading) else stringResource(R.string.downloading_progress, download.done, total),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(top = 12.dp, bottom = 4.dp),
    )
    if (total == null) {
        LinearProgressIndicator(Modifier.fillMaxWidth())
    } else {
        LinearProgressIndicator(progress = { download.done.toFloat() / total }, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun SongRow(
    app: KalimbaApp,
    entry: SongRepository.Entry,
    lang: String,
    favorite: Boolean,
    onOpen: () -> Unit,
    onFavoriteChange: (Boolean) -> Unit,
    onDelete: () -> Unit,
) {
    val loaded = entry.song
    val locale = LocalConfiguration.current.locales[0]
    val date = remember(entry.added, locale) { DateFormat.getDateInstance(DateFormat.SHORT, locale).format(Date(entry.added)) }
    ListItem(
        headlineContent = {
            Text(
                loaded?.song?.title ?: entry.id,
                style = MaterialTheme.typography.titleMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        },
        overlineContent = loaded?.song?.artist?.takeIf { it.isNotBlank() }?.let {
            { Text(it, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        },
        supportingContent = {
            Text(
                if (loaded != null) "${songInfo(app, loaded, lang)} · $date" else stringResource(R.string.song_broken, entry.error ?: ""),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        },
        trailingContent = {
            Row {
                IconToggleButton(checked = favorite, onCheckedChange = onFavoriteChange) {
                    Icon(
                        if (favorite) StarIcon else StarOutlineIcon,
                        stringResource(if (favorite) R.string.favorite_remove else R.string.favorite_add),
                    )
                }
                IconButton(onClick = onDelete) { Icon(Icons.Filled.Delete, stringResource(R.string.delete)) }
            }
        },
        modifier = Modifier.fillMaxWidth().clickable(enabled = loaded != null, onClick = onOpen),
    )
}

/** Broken files, which have no title or length, go last in any order. */
private fun SongSort.comparator(): Comparator<SongRepository.Entry> {
    val byTitle = compareBy<SongRepository.Entry> { it.song?.song?.title?.lowercase() ?: it.id }
    val order = when (this) {
        SongSort.TITLE -> byTitle
        SongSort.ADDED -> compareByDescending<SongRepository.Entry> { it.added }.then(byTitle)
        SongSort.DURATION -> compareBy<SongRepository.Entry> { it.song?.seconds() }.then(byTitle)
        // Songs without an artist after those with one.
        SongSort.ARTIST -> compareBy<SongRepository.Entry> { it.song?.song?.artist?.takeIf { a -> a.isNotBlank() }?.lowercase() ?: "\uFFFF" }
            .then(byTitle)
    }
    return compareBy<SongRepository.Entry> { it.song == null }.then(order)
}

private fun LoadedSong.seconds(): Int = tempoMap.secondsAt(song.endBeat).toInt()

/** Every word of [query] is found in the title or the artist, ignoring case; a broken file is matched by its name. */
private fun SongRepository.Entry.matches(query: String): Boolean {
    val words = query.split(Regex("\\s+")).filter { it.isNotEmpty() }
    if (words.isEmpty()) return true
    val song = song?.song
    val text = if (song != null) "${song.title} ${song.artist.orEmpty()}" else id
    return words.all { text.contains(it, ignoreCase = true) }
}

/** "Kalimba, 21 keys · C major · 2:15" */
private fun songInfo(app: KalimbaApp, loaded: LoadedSong, lang: String): String {
    val song = loaded.song
    val instrument = app.catalog.instrumentDef(song.instrument)?.name?.get(lang) ?: song.instrument
    val tuning = app.catalog.tuningDef(song.tuning)?.name?.get(lang) ?: song.tuning
    val seconds = loaded.seconds()
    return "$instrument · $tuning · ${seconds / 60}:${"%02d".format(seconds % 60)}"
}
