# Dictionary data and reproduction

The catalog records the size and SHA-256 of each compressed UTF-8 JSON file. Each pack has its own terms, independent of the application code. The data was selected and reformatted for local lookup. Source snapshots can change. Compare hashes before comparing rebuilt files. Preserve the notices when redistributing the data.

* **English** uses WordNet 3.1, copyright 2011 Princeton University. See [the full licence](WORDNET.txt). Words, glosses including examples where available, antonyms and derivational links are selected from the four data files. English base-form hints use a separate small set of heuristic rules.
* **Visual** uses Unicode CLDR 49.1.0, copyright 2001–2026 Unicode, Inc. See [Unicode License v3](UNICODE.txt). Short emoji descriptions and localized language and place names are joined on the same identifier. Coverage varies by locale. For Tagalog the Filipino locale is used. Northern Sotho uses nso.
* **Chinese** adapts CC-CEDICT, maintained by the CC-CEDICT community and published by [MDBG](https://www.mdbg.net/chinese/dictionary?page=cc-cedict), incorporating CEDICT copyright 1997, 1998 Paul Andrew Denisowski. Traditional, simplified, numbered pinyin and glosses are repacked. [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
* **Kaikki** packs adapt [English Wiktionary](https://en.wiktionary.org/) entries via [Kaikki](https://kaikki.org/dictionary/) and Wiktextract. Copyright belongs to the respective contributors, identified through each entry's history. Short senses are filtered by part of speech and tags and deduplicated. [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). See [attribution](../ATTRIBUTION.html).
* **WikDict** packs adapt English bilingual data from [WikDict](https://download.wikdict.com/dictionaries/tei/no-infl/) and [FreeDict](https://freedict.org/), edition 2026.12.07. Copyright 2002–2026 Wiktionary contributors and 2014–2026 Karl Bartel (WikDict). [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The conversion selects translation groups and short contextual definitions, omits proper-name entries tagged pn and indexes both directions. Reverse lookup is limited by the original English-source dataset.

## Build

Using Python 3.11 or later, set up a local source directory.

1. Extract the npm releases wordnet-db@3.1.14, cldr-annotations-full@49.1.0 and cldr-localenames-full@49.1.0 into wn/, cldr/ and names/ respectively, retaining package/ under each.
2. Save the CC-CEDICT compressed file from MDBG as cedict.gz. Download each Kaikki source listed in catalog.json as TAG.jsonl, substituting the catalog key.
3. Save the WikDict TEI files as eng-XXX.tei using the source filenames in catalog.json. For the packs initially obtained from FreeDict, the original TEI files are also in the 2026.12.07 source archives. Check sourceSha256 against the extracted XML.
4. Run `python scripts/build-library.py SOURCE_DIRECTORY`, then `python scripts/build-wikdict.py SOURCE_DIRECTORY`. The second command extends the first catalog.
5. Bump the app asset and service worker versions after changing files. Run `node --test web/check-web.mjs` and `python web/check-library.py` with a local server mounting BableTalk under /BableTalk/ on port 8765.

These are reference resources. Some entries include adult, historical, dated or sensitive language. Content and language pairs have not all been independently reviewed.

## Additional Wiktionary packs

After building the base and WikDict catalogs, run `python scripts/build-library.py SOURCE_DIRECTORY --extend`. Use the 52 additional language snapshots named TAG.jsonl and the English translation table snapshot named English.jsonl.gz. URLs and SHA-256 values are in catalog.json. The script groups English translations by part of speech and sense, including nested sense translations. These reverse indexes cover Igbo, Luganda, Northern Sotho, Sinhala, Slovene, Tswana and a shared Serbo-Croatian vocabulary. The latter is not filtered by regional standard. The Arabic builder keeps vocalized headwords when their consonants match the source, preserving distinct noun senses. The Kaikki attribution and CC BY-SA 4.0 licence above apply to all these adaptations.
