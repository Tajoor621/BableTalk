package com.babeltalk.local

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import java.io.File
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.view.WindowManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.facebook.react.bridge.*
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.translate.*
import java.util.Locale

/** No inference network calls. Download is a separate explicit setup action. */
class BabelLocalModule(private val app: ReactApplicationContext) : ReactContextBaseJavaModule(app) {
  private val main = Handler(Looper.getMainLooper())
  private val audio = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private var tts: TextToSpeech? = null
  private var speechReady = false
  private var speechPromise: Promise? = null
  private var activeUtterance: String? = null
  private var previousMode = AudioManager.MODE_NORMAL
  private var previousSpeaker = false
  private var routeActive = false
  @Volatile private var sessionActive = false
  private var privatePlayback = false
  private val deviceCallback = object : AudioDeviceCallback() {
    override fun onAudioDevicesRemoved(devices: Array<out AudioDeviceInfo>) {
      if (privatePlayback && speechPromise != null) { tts?.stop(); finishSpeech("Headphone output changed. Playback stopped to protect privacy.") }
    }
  }
  private var exportOpen = false // accessed on the main thread
  private val exportListener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode == 6213) exportOpen = false
    }
  }
  private fun sweepExports() {
    val directory = File(app.cacheDir, "exports")
    directory.listFiles()?.forEach { file ->
      check(file.delete() || !file.exists()) { "Could not remove an old private export." }
    }
  }
  init {
    // A previous process's temporary exports never survive the next launch.
    sweepExports()
    app.addActivityEventListener(exportListener)
    audio.registerAudioDeviceCallback(deviceCallback, main)
  }
  private class TranslatorEntry(val client: Translator) {
    var inFlight = 0
    var retired = false
  }
  private val translatorLock = Any()
  private val translators = mutableMapOf<String, TranslatorEntry>()
  private var translatorsInvalidated = false
  override fun getName() = "BabelLocal"
  private fun valid(code: String) = TranslateLanguage.fromLanguageTag(code) == code
  // Retain at most three cached pairs. Evicted clients finish their outstanding
  // downloads/translations before closing; active work may temporarily exceed the cap.
  private fun retire(entry: TranslatorEntry) {
    entry.retired = true
    if (entry.inFlight == 0) entry.client.close()
  }
  private fun acquireTranslator(a: String, b: String): TranslatorEntry = synchronized(translatorLock) {
    check(!translatorsInvalidated) { "Translation module is closed" }
    require(valid(a) && valid(b) && a != b) { "Unsupported translation pair" }
    val key = "$a:$b"
    if (key !in translators && translators.size >= 3) {
      translators.keys.firstOrNull()?.let { translators.remove(it)?.let(::retire) }
    }
    translators.getOrPut(key) {
      TranslatorEntry(Translation.getClient(TranslatorOptions.Builder().setSourceLanguage(a).setTargetLanguage(b).build()))
    }.also { it.inFlight++ }
  }
  private fun releaseTranslator(entry: TranslatorEntry) = synchronized(translatorLock) {
    entry.inFlight--
    if (entry.retired && entry.inFlight == 0) entry.client.close()
  }
  @ReactMethod fun preparePair(a: String, b: String, promise: Promise) {
    if (sessionActive) { promise.reject("BUSY", "End the session before downloading models"); return }
    try {
      val entry = acquireTranslator(a,b)
      try {
        entry.client.downloadModelIfNeeded(DownloadConditions.Builder().requireWifi().build())
          .addOnCompleteListener { task ->
            try {
              if (task.isSuccessful) promise.resolve(true)
              else promise.reject("MODEL_DOWNLOAD", task.exception ?: IllegalStateException("Model download cancelled"))
            } finally { releaseTranslator(entry) }
          }
      } catch (e: Exception) { releaseTranslator(entry); throw e }
    } catch (e: Exception) { promise.reject("PAIR", e) }
  }
  @ReactMethod fun pairReady(a: String, b: String, promise: Promise) {
    if (!valid(a) || !valid(b)) { promise.resolve(false); return }
    if (a == b) { promise.resolve(true); return }
    RemoteModelManager.getInstance().getDownloadedModels(TranslateRemoteModel::class.java)
      .addOnSuccessListener { models ->
        val downloaded = models.map { it.language }.toSet()
        promise.resolve(listOf(a,b).filter { it != "en" }.all { it in downloaded })
      }.addOnFailureListener { promise.reject("MODEL_STATUS", it) }
  }
  @ReactMethod fun translate(text: String, a: String, b: String, promise: Promise) {
    if (text.length > 8000) { promise.reject("TOO_LONG", "Use a shorter turn"); return }
    if (a == b && valid(a)) { promise.resolve(text); return }
    try {
      // Deliberately no downloadModelIfNeeded call here.
      val entry = acquireTranslator(a,b)
      try {
        entry.client.translate(text).addOnCompleteListener { task ->
          try {
            if (task.isSuccessful) promise.resolve(task.result)
            else promise.reject("TRANSLATION", "Offline translation failed. Prepare the pair in Models first.", task.exception)
          } finally { releaseTranslator(entry) }
        }
      } catch (e: Exception) { releaseTranslator(entry); throw e }
    } catch (e: Exception) { promise.reject("TRANSLATION", e) }
  }
  @ReactMethod fun setSessionActive(active: Boolean, promise: Promise) {
    sessionActive = active
    main.post {
      if (active) app.currentActivity?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      else app.currentActivity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      promise.resolve(true)
    }
  }
  @ReactMethod fun initSpeech(promise: Promise) {
    main.post {
      if (speechReady) { promise.resolve(true); return@post }
      if (tts != null) { promise.reject("TTS_BUSY", "Voice engine is still starting"); return@post }
      tts = TextToSpeech(app) { status -> main.post {
        speechReady = status == TextToSpeech.SUCCESS
        if (speechReady) {
          tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String?) {}
            override fun onDone(id: String?) { finishSpeech(null, id) }
            @Deprecated("Legacy callback") override fun onError(id: String?) { finishSpeech("Offline voice failed", id) }
            override fun onError(id: String?, errorCode: Int) { finishSpeech("Offline voice failed ($errorCode)", id) }
            override fun onStop(id: String?, interrupted: Boolean) { finishSpeech("Playback stopped", id) }
          })
          promise.resolve(true)
        } else { tts?.shutdown(); tts = null; promise.reject("TTS_INIT", "No speech engine installed. Translated text remains available.") }
      } }
    }
  }
  @ReactMethod fun offlineVoices(promise: Promise) {
    main.post {
      val result = Arguments.createArray()
      tts?.voices?.filter { !it.isNetworkConnectionRequired && !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) }?.forEach {
        val item = Arguments.createMap(); item.putString("language", it.locale.language); item.putString("name", it.name); result.pushMap(item)
      }
      promise.resolve(result)
    }
  }
  private fun route(destination: String) {
    previousMode = audio.mode; previousSpeaker = audio.isSpeakerphoneOn; routeActive = true
    audio.mode = AudioManager.MODE_IN_COMMUNICATION
    if (Build.VERSION.SDK_INT >= 31) {
      val headphones = setOf(AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_USB_HEADSET)
      val device = audio.availableCommunicationDevices.firstOrNull { if (destination == "speaker") it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER else it.type in headphones }
        ?: throw IllegalStateException("Requested output is unavailable. Connect headphones or select phone speaker.")
      check(audio.setCommunicationDevice(device)) { "The operating system rejected the output route" }
    } else {
      if (destination == "headphones" && !audio.isWiredHeadsetOn) { throw IllegalStateException("Use wired headphones on Android 7–11. Explicit Bluetooth routing requires Android 12+.") }
      audio.isSpeakerphoneOn = destination == "speaker"
    }
  }
  private fun restoreRoute() {
    if (!routeActive) return
    if (Build.VERSION.SDK_INT >= 31) audio.clearCommunicationDevice()
    audio.isSpeakerphoneOn = previousSpeaker; audio.mode = previousMode; routeActive = false
  }
  private fun finishSpeech(error: String?, id: String? = null) { main.post {
    if (id != null && id != activeUtterance) return@post
    activeUtterance = null
    val pending = speechPromise; speechPromise = null; privatePlayback = false; restoreRoute()
    if (error == null) pending?.resolve(true) else pending?.reject("TTS", error)
  } }
  @ReactMethod fun speak(text: String, lang: String, destination: String, promise: Promise) =
    speakAtRate(text, lang, destination, 1.0, promise)
  @ReactMethod fun speakAtRate(text: String, lang: String, destination: String, rate: Double, promise: Promise) {
    main.post {
      if (!speechReady || tts == null) { promise.reject("TTS_NOT_READY", "Prepare the voice engine first"); return@post }
      if (speechPromise != null) { promise.reject("TTS_BUSY", "Wait for playback to finish"); return@post }
      if (rate !in 0.5..1.5 || destination !in setOf("speaker", "headphones") || text.length > 3500) { promise.reject("TTS_INPUT", "Invalid output or text too long"); return@post }
      val language = Locale.forLanguageTag(lang).language
      val voice = tts?.voices?.filter { it.locale.language == language && !it.isNetworkConnectionRequired && !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) }?.maxByOrNull { it.quality }
      if (voice == null) { promise.reject("VOICE_MISSING", "Install an offline $lang voice in device Settings. Translated text is available."); return@post }
      try {
        route(destination)
        tts?.voice = voice
        tts?.setSpeechRate(rate.toFloat())
        tts?.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        privatePlayback = destination == "headphones"
        speechPromise = promise
        activeUtterance = "babel-${System.nanoTime()}"
        if (tts?.speak(text, TextToSpeech.QUEUE_FLUSH, Bundle(), activeUtterance) != TextToSpeech.SUCCESS) finishSpeech("Speech engine rejected playback")
      } catch (e: Exception) { restoreRoute(); promise.reject("AUDIO_ROUTE", e) }
    }
  }
  @ReactMethod fun copyText(text: String, promise: Promise) { main.post {
    try {
      val clipboard = app.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      clipboard.setPrimaryClip(ClipData.newPlainText("BableTalk translation", text))
      promise.resolve(true)
    } catch (error: Exception) { promise.reject("CLIPBOARD", error) }
  } }
  @ReactMethod fun stopSpeech(promise: Promise) { main.post { tts?.stop(); finishSpeech("Playback stopped"); promise.resolve(true) } }
  @ReactMethod fun exportTranscript(content: String, format: String, promise: Promise) {
    main.post {
      try {
        require(format in setOf("json", "txt")) { "Unsupported export format" }
        val activity = app.currentActivity ?: throw IllegalStateException("Open BabelTalk to export")
        check(!exportOpen) { "Close the current share sheet before exporting again." }
        sweepExports()
        val directory = File(app.cacheDir, "exports"); directory.mkdirs()
        val file = File(directory, "BabelTalk-${System.currentTimeMillis()}.$format"); file.writeText(content, Charsets.UTF_8)
        val uri = FileProvider.getUriForFile(app, "${app.packageName}.exports", file)
        val intent = Intent(Intent.ACTION_SEND).setType(if (format == "json") "application/json" else "text/plain")
          .putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        exportOpen = true
        try {
          activity.startActivityForResult(Intent.createChooser(intent, "Export BabelTalk session"), 6213)
        } catch (error: Exception) {
          exportOpen = false
          file.delete()
          throw error
        }
        promise.resolve(true)
      } catch (e: Exception) { promise.reject("EXPORT", e) }
    }
  }
  override fun invalidate() {
    app.removeActivityEventListener(exportListener)
    audio.unregisterAudioDeviceCallback(deviceCallback)
    synchronized(translatorLock) {
      translatorsInvalidated = true
      translators.values.forEach(::retire)
      translators.clear()
    }
    main.post { app.currentActivity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); tts?.stop(); finishSpeech("App closed"); tts?.shutdown(); tts = null }
    super.invalidate()
  }
}
