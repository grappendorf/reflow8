# Reflow 8 – Handbook

User handbook (English only) as a PDF, 7.5 × 9.25 inches, dark design. It describes the app and, at the same time, what the settings do inside the mixer. Structure and tools (`build.py`, `css/`, `fonts/`) come from the project steva Steve; the colours are adapted to the app.

## Build

```
scripts/handbook.sh            # only the PDF
scripts/handbook.sh --screens  # take the screenshots again first
```

Result: `handbook/build/Reflow-8-Handbook.pdf` (plus `.html` as a preview). `build/` is not in Git.

Requirements: Python 3, Chrome/Chromium/Vivaldi (other path through `$CHROME`), `qpdf` recommended (page numbers in the table of contents).

## Screenshots

`scripts/handbook-screens.sh` starts the user interface in a browser with sample data (no mixer needed) and lets `handbook/screens.mjs` write the pictures to `img/screens/`, always in English. The sample data and the switches for it (`?lang=en`, `?live`, `?open=input:0`, `?pairing`, `#mini`) are in `src/i18n.ts`, `src/store.ts` and `src/App.tsx`.

When the user interface changes: take the pictures again and update the texts.

## Layout

| Path | Content |
|---|---|
| `pages/en/*.html` | one file per part, in the order of the file names |
| `pages/en/book.json` | file name, title, date, version, cover texts |
| `css/handbook.css` | page format, colours (variables in `:root`), all building blocks |
| `img/screens/` | screenshots |
| `img/drawings.py` | draws `img/pattern.svg` |
| `screens.mjs` | takes the screenshots |

The class names in the HTML and the keys in `book.json` are German because they come from the original tool.

## Writing rules

- English, short sentences, British spelling. Copy the labels of the app word for word.
- Every chapter only assumes what comes before it and ends with “Key points”.
- Do not make anything up. Facts about the mixer come from the manufacturer’s quick start guide (in our own words) and from observed behaviour. What has not been confirmed on the device is marked as such in the text.
- Technical terms in bold when they first appear, and in the glossary (appendix D).
- Use only existing building blocks: `kbd`, `.knopf`, `code`, `pre.prompt`, `aside.kasten` (`tipp`, `achtung`), `.karten`, `ol.schritte`, `ul.checkliste`, `ul.zusammenfassung`, `figure.abbildung`, `table.zusammen`.
