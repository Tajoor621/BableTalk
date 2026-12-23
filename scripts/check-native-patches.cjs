// Fail CI when a pinned native dependency has not received every expected patch.
const fs = require('fs');
const path = require('path');

function checkFile(file, present, absent = []) {
  const text = fs.readFileSync(file, 'utf8');
  for (const marker of present) {
    if (
      !(typeof marker === 'string' ? text.includes(marker) : marker.test(text))
    ) {
      throw new Error(`${file}: missing patched marker ${String(marker)}`);
    }
  }
  for (const marker of absent) {
    if (
      typeof marker === 'string' ? text.includes(marker) : marker.test(text)
    ) {
      throw new Error(`${file}: unexpected unpatched marker ${String(marker)}`);
    }
  }
}

function verifyNativePatches() {
  const root = name => path.dirname(require.resolve(`${name}/package.json`));
  for (const name of [
    '@fugood/react-native-audio-pcm-stream',
    'react-native-fs',
  ]) {
    const dir = root(name);
    checkFile(path.join(dir, 'android/build.gradle'), [/namespace\s+"[^"]+"/]);
    checkFile(
      path.join(dir, 'android/src/main/AndroidManifest.xml'),
      [],
      [/\spackage="/],
    );
  }

  const ort = root('onnxruntime-react-native');
  checkFile(
    path.join(ort, 'android/build.gradle'),
    ['REACT_NATIVE_MINOR_VERSION < 71', 'onnxruntime-android:1.24.3@aar'],
    [
      'VersionNumber.parse(REACT_NATIVE_VERSION) < VersionNumber.parse("0.71")',
      'onnxruntime-android:latest.integration@aar',
      'api "org.mockito:mockito-core:2.28.2"',
      'implementation "junit:junit:4.12"',
    ],
  );
  checkFile(path.join(ort, 'cpp/Env.h'), [
    '#include <cstdlib>',
    '::setenv("ORT_DISABLE_TELEMETRY", "1", 1);',
    'ortEnv_->DisableTelemetryEvents();',
  ]);

  const pcm = root('@fugood/react-native-audio-pcm-stream');
  checkFile(
    path.join(
      pcm,
      'android/src/main/java/com/imxiqi/rnliveaudiostream/RNLiveAudioStreamModule.java',
    ),
    [
      'import android.media.AudioManager;',
      'import android.media.AudioDeviceInfo;',
      'import android.content.Context;',
      'private volatile boolean isRecording; // BABELTALK_PHONE_CAPTURE',
      'private Thread recordingThread;',
      'recordingThread != null && recordingThread.isAlive()',
      'recorder.setPreferredDevice(phone)',
      'promise.reject("MIC_ROUTE"',
      'promise.reject("CAPTURE_INIT", "AudioRecord initialization failed")',
      'try { recorder.startRecording(); } catch (Exception e)',
      'recordingThread = new Thread',
      'recorder.getRoutedDevice()',
      'Base64.encodeToString(buffer, 0, bytesRead, Base64.NO_WRAP)',
      'public void stop(Promise promise)',
      'previous.join(3000)',
      'int recordingBufferSize = bufferSize * 3;\n        try {',
      'promise.reject("CAPTURE_INIT", error)',
      'finally {\n                    isRecording = false;',
      '@ReactMethod public void addListener(String eventName)',
      '@ReactMethod public void removeListeners(double count)',
    ],
    [
      'private boolean isRecording;',
      'public void stop()',
      'Base64.encodeToString(buffer, Base64.NO_WRAP)',
    ],
  );
  checkFile(
    path.join(pcm, 'ios/RNLiveAudioStream.m'),
    [
      'BABELTALK_PHONE_CAPTURE',
      '[audioSession setActive:YES error:&error]',
      '[audioSession setPreferredInput:phone error:&error]',
      'RCT_EXPORT_METHOD(stop:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)',
      'resolve(@YES);',
      '_recordState.mIsRunning = true;\n    for (int i = 0; i < kNumberBuffers; i++) {',
      'AVAudioSession.sharedInstance.currentRoute.inputs',
      'if (!phoneInput)',
      '_recordState.mQueue = NULL;',
      'if (_recordState.mQueue != NULL) AudioQueueDispose(_recordState.mQueue, true);',
    ],
    ['RCT_EXPORT_METHOD(stop) {'],
  );
}
if (require.main === module) {
  verifyNativePatches();
  console.log('All native compatibility patch markers verified.');
}
module.exports = { verifyNativePatches };
