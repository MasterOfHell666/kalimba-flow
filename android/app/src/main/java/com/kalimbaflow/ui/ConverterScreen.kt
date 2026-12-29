package com.kalimbaflow.ui

import android.annotation.SuppressLint
import android.net.Uri
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import com.kalimbaflow.KalimbaApp
import com.kalimbaflow.core.SongFormatException
import com.kalimbaflow.data.SongRepository
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.IOException

private const val SONG_LINK = "/song/"

/**
 * The MIDI converter: the page of the web version, which puts its songs into this app's library.
 * Its links leave it: to a song just added ([onOpenSong]), or back to the song list ([onBack]).
 * [onFailed] gets the reason when the page can't be loaded.
 */
@SuppressLint("SetJavaScriptEnabled") // our own page; every other one is kept out below
@Composable
fun ConverterScreen(app: KalimbaApp, onBack: () -> Unit, onOpenSong: (String) -> Unit, onFailed: (String) -> Unit) {
    val lang = currentLang()
    var choosing by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }
    // Any type: file managers label .mid files differently; the page checks the content.
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        choosing?.onReceiveValue(uri?.let { arrayOf(it) }) // null lets the page ask again
        choosing = null
    }
    AndroidView(
        factory = { context ->
            WebView(context).apply {
                // A WebView that wraps its content takes the page's vh for 0: the tab has no height then.
                layoutParams = ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT)
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                addJavascriptInterface(ConverterBridge(app, lang), "KalimbaApp")
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                        val link = request.url.fragment.orEmpty()
                        if (link.startsWith(SONG_LINK)) onOpenSong(link.removePrefix(SONG_LINK)) else onBack()
                        return true
                    }

                    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                        if (request.isForMainFrame) onFailed(error.description.toString())
                    }
                }
                webChromeClient = object : WebChromeClient() {
                    override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                        choosing = callback
                        picker.launch(arrayOf("*/*"))
                        return true
                    }
                }
                loadUrl(SongRepository.SITE + "converter/")
            }
        },
        onRelease = { it.destroy() },
        modifier = Modifier.fillMaxSize().imePadding(),
    )
}

/** What the page sees as window.KalimbaApp (web/public/converter/app.js); called off the main thread. */
private class ConverterBridge(private val app: KalimbaApp, private val lang: String) {
    @JavascriptInterface
    fun language(): String = lang

    @JavascriptInterface
    fun instrument(): String = app.settings.instrument

    /** Imports a song file: { id, title, replaced }, or { error } with the reason. */
    @JavascriptInterface
    fun addSong(text: String): String = buildJsonObject {
        try {
            val result = app.songs.import(text)
            put("id", result.id)
            put("title", result.title)
            put("replaced", result.replaced)
        } catch (e: SongFormatException) {
            put("error", e.message)
        } catch (e: IOException) {
            put("error", e.message)
        }
    }.toString()
}
