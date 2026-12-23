# Phase 7 — narrow native storage API (deferred)

No bridge or database change was made in this phase: the Phase 3 guard
remains in place. The local JS/SQLite tests pass but neither native bridge
can be exercised here (no Android SDK, iOS Xcode or native test devices).
The full native compatibility coverage required for this change cannot
be completed in this run.

## Proposed fixed bridge

Replace JS-exported execute with native methods on the existing serial
database queue; preserve the exact version-1 schema, column types and
stored values from src/storage/sessions.ts.

| Method | Existing semantics to preserve |
|---|---|
| init | Create the existing tables/index if absent; existing user_version=1; enforce foreign_keys and secure_delete. |
| createSession | Bound id/start/languages, null end and dialects. |
| insertUtterance | Validate open parent and insert all eleven fields atomically. |
| updateUtterance | Update exactly the existing seven fields by id and session_id. |
| setDialect | Whitelist speaker A/B, fixed column per speaker. |
| endSession | Set end time once, leaving already closed sessions unchanged. |
| listSessions | Descending start_time, limit 200. |
| readUtterances | Exact existing field values ordered by timestamp,id. |
| deleteSession | Single immediate transaction and rollback on failure, retaining cascade deletion. |

Use prepared parameters, no dynamic caller SQL, no JS-exported generic
execute, and a private initializer for the existing DDL. Update src/native,
src/storage/sessions.ts, both BabelStorage modules and mock/unit callers
together. Keep the native executor/dispatch queue and JS session queue.

## Required rollout tests

Create a v1 database using the current SQL, insert multilingual/RTL
text, null dialects, warnings, revisions and both open/closed sessions;
close it. Open the *same* database via the new native bridge on Android
instrumentation and iOS XCTest. Assert identical schema SQL and
PRAGMA user_version, all column names/values, order, list limit, and
export JSON/text. Exercise all operations, missing/closed-parent
rejection, invalid speaker, concurrent adds/updates/deletes, rollback
and reopen. Prove the JS native method surface no longer exposes execute.
Run end-to-end app and device tests for conversation/save/review/delete,
then native release builds; no migration or schema version change.
Do not ship the narrowed bridge until both real-platform fixtures pass.
