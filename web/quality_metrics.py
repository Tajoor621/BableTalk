"""Small reproducible diagnostics for reference audio and OCR fixtures."""
import re
import unicodedata


def error_rate(reference, actual, *, words=False):
    def units(text):
        text = unicodedata.normalize("NFC", text)
        if words:
            return re.findall(r"\w+", text.casefold())
        return list(text.strip())

    expected, observed = units(reference), units(actual)
    if not expected:
        raise ValueError("Reference must contain at least one unit")
    row = list(range(len(observed) + 1))
    for i, unit in enumerate(expected, 1):
        next_row = [i]
        for j, value in enumerate(observed, 1):
            next_row.append(min(row[j] + 1, next_row[-1] + 1,
                                row[j - 1] + (unit != value)))
        row = next_row
    return row[-1] / len(expected)
