package com.kalimbaflow.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import com.kalimbaflow.KalimbaApp
import com.kalimbaflow.R
import com.kalimbaflow.core.songSearchUrl

/** Where a new song comes from: a file, the internet or a MIDI file for the converter. */
@Composable
fun AddSongDialog(onFile: () -> Unit, onSearch: () -> Unit, onConvert: () -> Unit, onDismiss: () -> Unit) {
    @Composable
    fun Option(icon: ImageVector, label: Int, onClick: () -> Unit) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier
                .fillMaxWidth()
                .clickable {
                    onDismiss()
                    onClick()
                }
                .padding(vertical = 12.dp),
        ) {
            Icon(icon, contentDescription = null)
            Text(stringResource(label), style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(start = 16.dp))
        }
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.add_song)) },
        text = {
            Column {
                Option(FileIcon, R.string.add_from_file, onFile)
                Option(Icons.Filled.Search, R.string.add_from_internet, onSearch)
                Option(ConverterIcon, R.string.add_from_midi, onConvert)
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

/**
 * Asks for a song's name and opens Google's AI with the request for its tab. The app can't read the
 * answer there, so the dialog stays open for the user to come back with it copied.
 */
@Composable
fun SearchSongDialog(app: KalimbaApp, onPaste: () -> Unit, onDismiss: () -> Unit) {
    var name by rememberSaveable { mutableStateOf("") }
    val lang = currentLang()
    val browser = LocalUriHandler.current
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }

    fun search() {
        if (name.isBlank()) {
            focus.requestFocus()
            return
        }
        val instrument = app.catalog.build(app.settings.instrument, app.catalog.defaultTuning)!!
        browser.openUri(songSearchUrl(name.trim(), instrument, lang))
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.search_song_title)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    placeholder = { Text(stringResource(R.string.search_song_hint)) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { search() }),
                    modifier = Modifier.fillMaxWidth().focusRequester(focus),
                )
                Text(stringResource(R.string.search_song_steps))
            }
        },
        confirmButton = { TextButton(onClick = ::search) { Text(stringResource(R.string.search_song)) } },
        dismissButton = {
            Row {
                TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) }
                TextButton(onClick = onPaste) { Text(stringResource(R.string.paste)) }
            }
        },
    )
}
