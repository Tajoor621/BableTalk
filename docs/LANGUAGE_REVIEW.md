# Language review

This process ties every Urdu, Pashto, and Chinese translation in the phrasebook to a named reviewer, the sources they used, and a date. Any edit to a phrase marks its translation for review again. The process records who reviewed what and when. It does not judge correctness, and it cannot replace a native speaker.

## Reference sources

The registry is `src/translate/language-sources.json`. Each source has an id, languages, role, URL, scope, check date, and availability.

| Id | Language | Role | Reference | Availability |
| --- | --- | --- | --- | --- |
| `bbc-pashto` | Pashto | Primary | https://www.bbc.com/pashto | restricted |
| `ptv-national-pashto` | Pashto | Secondary | https://www.ptv.com.pk (regional programming) | unverified |
| `bbc-news-english` | English meaning | Meaning | https://www.bbc.com/news | active |
| `ptv-news-urdu` | Urdu | Primary | https://www.ptv.com.pk/ptvNews | unverified |
| `rekhta-dictionary` | Urdu, English meaning | Meaning | https://www.rekhtadictionary.com | active |
| `oxford-english-urdu` | English and Urdu | Meaning | Oxford English-Urdu Dictionary, Karachi, 2014 (print) | print |
| `cn-care-labels` | Chinese | Primary | Supplier labels and the Chinese care labelling standard | unverified |

Notes on the sources:

- **BBC Pashto** is the main Pashto reference. Broadcasts were reported banned in Afghanistan on 13 October 2026, so the website may be the only route. Reviewers should record whether they used it.
- **PTV** is Pakistan Television. Its Urdu news channel is the main Pakistani Urdu reference. A dedicated PTV Pashto news service was not confirmed. PTV National carries regional-language programming, including Pashto, so identify the exact programme before citing it.
- **Rekhta** is run by Rekhta Foundation in India. Use it for Urdu meanings, idioms, and usage. It is not evidence of Pakistani usage on its own.
- **Oxford English-Urdu Dictionary** (Shanul Haq Haqqee, Oxford University Press, Karachi, 2014, ISBN 9780195793406) is a Pakistan-published print reference for meanings.
- Sources marked **unverified** still need a person to confirm the URL and content before they are cited in a decision.

## Dialect policy (owner decision pending)

The owner must choose the default variety and record the choice here:

1. Standard written Pashto and Urdu in news register, with regional variants noted in each entry. **Recommended.**
2. Pakistani Pashto and Urdu as the default, with Afghan Pashto variants marked.

Each reviewer records their own variety in `notes`, for example Peshawar Pashto, Kandahar Pashto, or Lahore Urdu.

## Reviewer requirements

- A native speaker of the language, who names their variety in `notes`.
- At least one source from the registry for every decision, listed in `sources_used` separated by semicolons.
- Reviewer names are stored in the ledger. The owner should decide how long they are kept.

## Workflow

1. After editing any phrase, run `npm run language:sync`. This creates records for new translations and flags changed ones.
2. Run `npm run language:export`. It writes `language-review-pending.csv` with every translation that is not yet reviewed, the suggested sources, and empty decision columns.
3. The reviewer fills in `decision` (`approve`, `correct`, or `reject`), `reviewer`, `sources_used`, and, for `correct`, `corrected_text`. Use `notes` for variety and reasons.
4. Run `node scripts/language-review.mjs import language-review-pending.csv`. Either every decision is applied, or nothing changes and the problems are listed.
5. Run `npm run language:check`. It must pass. CI runs it on every push.
6. Before a release, run `npm run language:release-check`. It fails until every translation is reviewed.

## Status meanings

| Status | Meaning |
| --- | --- |
| `draft` | Written by the assistant or not yet reviewed. Not for use in a release. |
| `needs-review` | Was reviewed, but its text has since changed. |
| `reviewed` | A named reviewer approved it, with a date and at least one registry source. |
| `disputed` | A reviewer rejected it. The reason is in `notes`. |

## Keeping it current

- `check` warns when a source's `checked` date is more than 90 days old. Re-check the source, update its availability and `checked` date, and note any change.
- If a source changes or disappears, update its availability in the registry, and re-review any translations that cite it.
- Once per quarter, re-review a sample of about 20 reviewed translations against current usage. Edit any that have changed, and they will be flagged automatically.

## Commands

| Command | Effect |
| --- | --- |
| `npm run language:sync` | Create or flag records to match the phrasebook. |
| `npm run language:sync -- --prune` | Also remove records for phrases that were deleted. |
| `npm run language:check` | Structural check. Drafts are allowed. |
| `npm run language:release-check` | Fails unless every translation is reviewed. |
| `npm run language:export` | Write the pending-review CSV. |
| `node scripts/language-review.mjs import <file>` | Apply reviewer decisions, or change nothing if any are invalid. |
| `npm run test:language` | Run the tool's tests. |

## Limits

- The tool does not call the sources. It cannot check that a URL is online; that is a manual step recorded in the registry.
- A reviewed status is only as good as the reviewer and the sources they used.
- The ledger contains reviewer names, which is personal data.

## Integration with the existing main branch

The uploaded language-review delta was built for a different phrasebook. We
kept the current 340 canonical phrases and 93 source variants byte-for-byte,
and retained the existing pinned CI actions, native compatibility assertions,
browser import tests and syntax checks. The uploaded ledger was synchronized
against this phrasebook: 462 draft records created, 68 draft text hashes
updated, and 816 orphan draft records pruned. No human-reviewed records were
removed. The active ledger covers 692 canonical Urdu, Pashto and Chinese
translations (all draft). Alias text, other languages and learned dictionary
entries are outside this ledger's coverage. CHANGES.txt is the original
archive's historical manifest, not an instruction to replace existing files.

The original source register and its check dates were supplied in the
archive; this integration does not independently certify their availability
or the accuracy of any translation. The normal CI structural check permits
draft entries. The separate release review gate is expected to fail until
the translations have actually been reviewed; it is not silently converted
into a passing check.
