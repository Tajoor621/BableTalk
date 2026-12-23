# Phase 0 — remediation baseline

Date: 2026-12-23 (Dubai). Source: GitHub `main` commit `0ca16c62d9ff9004e73fa18704fd3cbc1d916fad`, tree `10ae7b669c73c28e239d16d096376743a6bad0f5`. The mentioned upload was not available; the clean checkout was reconstructed from the older tracked checkout and exact current GitHub files, with an identical Git tree verified before testing. The older checkout's uncommitted work was not touched.

Environment: Linux, Node v24.24.0, npm 11.21.3, Java 21. Android SDK and macOS/Xcode unavailable. No application changes.

| Command | Result |
|---|---|
| `npm ci` | PASS (exit 0, postinstall ran) |
| `npm run typecheck` | PASS |
| `npm run lint -- --max-warnings=0` | PASS |
| `npm test` | PASS (10 suites, 49 passed, 1 existing skipped) |
| `node --test web/check-web.mjs` | PASS (13 tests) |
| `node --check web/operations.mjs` | PASS |
| `node --check web/translation.mjs` | PASS |
| `node --check web/app.mjs` | PASS |
| `node --check web/model-worker.mjs` | PASS |
| `node --check web/speech-worker.mjs` | PASS |
| `node --check sw.js` | PASS |
| `python3 scripts/check_sqlite.py` | PASS (schema, Unicode, parameter safety, FK and cascade) |
| `npx react-native bundle --platform android --dev false --entry-file index.js --bundle-output qa/android.bundle` | PASS |
| `npx react-native bundle --platform ios --dev false --entry-file index.js --bundle-output qa/ios.bundle` | PASS |
| `cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon` | SKIPPED — Android SDK absent |
| Xcode native build | SKIPPED — Linux, no Xcode |

Both Metro bundles completed and `qa/` was deleted. Metro warned that no assets destination was supplied (as in the requested command). No baseline verification that could run failed.

## npm ci output

```text
npm warn Unknown env config "http-proxy". This will stop working in the next major version of npm. See `npm help npmrc` for supported config options.
npm warn deprecated rimraf@3.0.2: Rimraf versions prior to v4 are no longer supported
npm warn deprecated inflight@1.0.6: This module is not supported, and leaks memory. Do not use it. Check out lru-cache if you want a good and tested way to coalesce async requests by a key value, which is much more comprehensive and powerful.
npm warn deprecated glob@7.2.3: Old versions of glob are not supported, and contain widely publicized security vulnerabilities, which have been fixed in the current version. Please update. Support for old versions may be purchased (at exorbitant rates) by contacting i@izs.me
npm warn deprecated @humanwhocodes/object-schema@2.0.3: Use @eslint/object-schema instead
npm warn deprecated @humanwhocodes/config-array@0.13.0: Use @eslint/config-array instead
npm warn deprecated eslint@8.57.1: This version is no longer supported. Please see https://eslint.org/version-support for other options.

> BabelTalk@0.0.1 postinstall
> node scripts/native-compat.cjs


added 869 packages in 14s

```
