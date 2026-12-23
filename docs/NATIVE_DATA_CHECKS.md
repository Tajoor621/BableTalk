# Phase 3 device qualification

The bridge still serializes normal session operations; no schema, stored
columns, user_version value or model pins changed. The temporary guard
rejects multiple statements (including extra SQL after a semicolon),
leading comment/prefix obfuscation, ATTACH, DETACH, VACUUM with arguments
(including INTO), and PRAGMA forms other than the three named reads.
The exact existing `PRAGMA user_version=1` initializer is the sole write
exception. No other PRAGMA assignment is permitted through JS. Internal
connection setup still enables foreign_keys and secure_delete.

## Native-device manual test (not executable from Jest mocks)

On an expendable development-test installation, run this from a temporary
debug-only JS harness against **NativeModules.BabelStorage** (do not ship
the harness). Use a dummy database and dummy conversation only.

```js
const sql = NativeModules.BabelStorage;
for (const statement of [
  "ATTACH DATABASE ':memory:' AS other",
  "DETACH DATABASE other",
  "VACUUM INTO 'dummy.sqlite'",
  "VACUUM /* comment */ INTO 'dummy.sqlite'",
  "/* prefix */ ATTACH DATABASE ':memory:' AS other",
  "PRAGMA journal_mode",
  "PRAGMA foreign_keys=OFF",
  "PRAGMA user_version=2",
  "SELECT 1; SELECT 2",
]) {
  try { await sql.execute(statement, []); throw new Error('Guard failed: ' + statement); }
  catch (error) { if (!String(error.message).includes('SQLITE_GUARD')) throw error; }
}
for (const statement of ['PRAGMA user_version', 'PRAGMA foreign_keys',
  'PRAGMA secure_delete', 'SELECT 1;']) {
  await sql.execute(statement, []);
}
```

Create, add/update, end, list, read, export and delete a dummy session in
the app. Confirm schema version remains 1 and that both foreign keys and
secure delete are enabled. Test the same flow against an existing v1
database.

- Android: export a dummy transcript, leave the chooser open and ensure
  the file remains readable. Close it, export a second time and verify
  the first file is gone. Force-stop and relaunch; inspect app-private
  `cache/exports` (debug run-as) and confirm empty. Capture a photo,
  cancel another, then force OCR failure and repeat. After each step
  `cache/camera` should contain no finished capture. Restart after an
  interrupted capture to verify the sweep.
- iOS: confirm the database directory, DB/sidecars, temporary export and
  camera JPEG have `NSFileProtectionComplete`; test on a passcode-protected
  device. Lock during recording and return after unlock; the app already
  stops background recording. Test read/export after unlocking and share
  sheet completion. Verify existing database data remains readable.
- iOS disk-space reason `E174.1`: verified on 2026-12-23 against
  [Apple required-reason API documentation](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacyaccessedapitypes/nsprivacyaccessedapitypereasons?changes=__3).
  This fits the observable insufficient-space rejection before model
  downloads in `src/models/store.ts`; no disk-space values leave the device.
- Android cleartext: the installed React Native Gradle plugin's
  `AgpConfiguratorUtils.configureBuildTypesForApp` explicitly sets release
  `usesCleartextTraffic` to false and debug to true during finalizeDsl.
  No placeholder override is necessary based on source inspection. Run
  `./gradlew :app:processReleaseManifest` and inspect the merged release
  manifest on a machine with the Android SDK; this was skipped locally.

Native device and compiled APK/IPA checks are pending where SDKs/devices
are unavailable; JS and SQLite checks do not prove native file protection.

## Phase 5 concurrency

- Regression tests were run against the original JS: the decode test expected
  two transcriptions but got one, and the conversation warning test lost the
  caller warning. Both now pass. The full TypeScript suite passed (51 tests,
  one pre-existing skip), as did strict lint and typecheck.
- Translation cache: on Android, prepare four or more distinct language pairs,
  launch overlapping translations using prepared pairs, alternate pairs, and
  invalidate/recreate the bridge during a task. Confirm each task settles
  without a closed-client error. A retired translator is held only until its
  last in-flight download/translation completes; the cache cap remains three.
- Screen capture: start, cancel before service startup, restart, stop via
  notification, stop via UI, revoke projection, and repeat. Confirm only the
  current capture emits PCM, no PCM after stop, no stale consent/promise,
  and no overlap during teardown. The 48 kHz mono PCM16 / three-sample
  averaging to 16 kHz format is unchanged. Main-thread ownership serializes
  stop/start and guards queued PCM callbacks.
- Android compile and real-device concurrency checks remain unverified here:
  the Android SDK and device are absent. These are not covered by Jest mocks.
