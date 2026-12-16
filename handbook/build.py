#!/usr/bin/env python3
"""Builds the handbook of the app Reflow 8 (one volume, dark design).

Tool adopted from the project steva Steve (handbook/build.py), which is why the
names in the code, the CSS classes and the keys of book.json are German.

The pages are in pages/<language>/ (one HTML file per part, in the order of the
file names). The result is
  build/<dateiname from book.json>.pdf|html

Steps:
  1. Read the pages in order, take the content of <main>, fill in the
     {{placeholders}} from book.json and join everything into one HTML file.
  2. Create a title page for each <section class="kapitel">
     (number, title, list of the h2 headings).
  3. Fill the table of contents (<nav class="inhalt" data-auto>) from chapters,
     introduction and appendices.
  4. Create running titles per section as named @page rules. In chapters the
     left page shows the chapter, the right page the current section (h2).
     CSS in Chrome cannot set the right one. It is added after printing as a
     second PDF layer (qpdf --overlay).
  5. Print with Chrome/Chromium headless. Then read the page numbers of the
     headings from the bookmarks in the PDF, put them into the table of
     contents and print a second time.
  6. Screenshots missing in img/screens/ are replaced by a placeholder box
     with the file name (the build does not stop).

Next to the PDF there is build/<dateiname>-targets.json: every heading of the
table of contents with chapter and page.

Without qpdf the build still works: the page numbers in the table of contents
and the right running title are missing, the chapter name is shown instead.

Needs Python 3 and Chrome/Chromium/Vivaldi (qpdf is recommended).
Usage:  python3 build.py   (browser path through $CHROME if needed)
"""

import html
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HIER = Path(__file__).resolve().parent
SEITEN = HIER / "pages"
AUSGABE = HIER / "build"
HAT_QPDF = shutil.which("qpdf") is not None
KAPITEL_MARKE = "Chapter"
SPRACHEN = ["en"]

CHROME_KANDIDATEN = [
    "google-chrome-stable", "google-chrome", "chromium", "chromium-browser",
    "microsoft-edge-stable", "vivaldi-stable", "vivaldi",
]
CHROME_ZEITLIMIT = 300  # seconds per print


def fehler(text):
    print(f"build.py: {text}", file=sys.stderr)
    sys.exit(1)


def finde_chrome():
    if os.environ.get("CHROME"):
        return os.environ["CHROME"]
    for name in CHROME_KANDIDATEN:
        pfad = shutil.which(name)
        if pfad:
            return pfad
    if sys.platform == "darwin":
        for ordner in (Path("/Applications"), Path.home() / "Applications"):
            for app, programm in (("Google Chrome", "Google Chrome"), ("Chromium", "Chromium")):
                pfad = ordner / f"{app}.app" / "Contents" / "MacOS" / programm
                if os.access(pfad, os.X_OK) and pfad.is_file():
                    return str(pfad)
    fehler("Chrome, Chromium or Vivaldi not found. Give the path in $CHROME.")


def attribute(tag):
    return {k: html.unescape(v) for k, v in re.findall(r'([\w-]+)="([^"]*)"', tag)}


def klassen(tag):
    return attribute(tag).get("class", "").split()


def nur_text(fragment):
    return html.unescape(re.sub(r"<[^>]+>", "", fragment)).strip()


def css_text(text):
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


# ------------------------------------------------------------ Joining

def lies_meta(sprache):
    """book.json: details of the volume (file name, title, date, cover texts)."""
    datei = SEITEN / sprache / "book.json"
    return json.loads(datei.read_text(encoding="utf-8")) if datei.exists() else {}


def lies_seiten(sprache, meta):
    ordner = SEITEN / sprache
    dateien = sorted(ordner.glob("*.html")) if ordner.is_dir() else []
    if not dateien:
        return None
    teile = []
    for datei in dateien:
        text = datei.read_text(encoding="utf-8")
        m = re.search(r"<main\b[^>]*>(.*)</main>", text, re.S)
        if not m:
            fehler(f"{datei.relative_to(HIER)}: no <main>")
        inhalt = m.group(1).strip()
        for schluessel, wert in meta.items():
            inhalt = inhalt.replace("{{" + schluessel + "}}", str(wert))
        offen = set(re.findall(r"\{\{(\w+)\}\}", inhalt)) - {"buchstabe"}
        if offen:
            fehler(f"{datei.relative_to(HIER)}: placeholders without a value in book.json: "
                   + ", ".join(sorted(offen)))
        teile.append(f"\n<!-- {datei.relative_to(SEITEN)} -->\n{inhalt}\n")
    return "".join(teile)


SECTION_ODER_UEBERSCHRIFT = re.compile(
    r"<section\b[^>]*>|<(h1|h2)\b([^>]*)>(.*?)</\1>", re.S)


def verarbeite(inhalt, sprache):
    """Assigns ids, collects the table of contents and the running titles,
    inserts the chapter title pages."""
    eintraege = []   # (stufe, id, nummer, titel)
    kapitel = {}     # id -> {"nr", "titel", "themen": [...]}
    seitenregeln = []
    aktuell = {"art": None, "id": None, "buchstabe": ""}
    zaehler = {"n": 0, "anhang": 0}

    def neue_id(vorschlag):
        zaehler["n"] += 1
        basis = re.sub(r"[^a-z0-9]+", "-", vorschlag.lower()).strip("-") or "section"
        return f"{basis}-{zaehler['n']}"

    def ersetze(m):
        tag = m.group(0)
        if tag.startswith("<section"):
            k = klassen(tag)
            art = next((x for x in ("kapitel", "anhang", "einleitung") if x in k), None)
            aktuell["art"] = art
            if art is None:
                return tag
            if art == "anhang":
                aktuell["buchstabe"] = chr(ord("A") + zaehler["anhang"])
                zaehler["anhang"] += 1
                tag = tag.replace("{{buchstabe}}", aktuell["buchstabe"])
            a = attribute(tag)
            if art == "kapitel":
                nr = a.get("data-nr", "?")
                sid = a.get("id") or f"chapter-{nr}"
                kapitel[sid] = {"nr": nr, "titel": a.get("data-titel", ""),
                                "kurztitel": a.get("data-kurztitel", ""), "themen": []}
                eintraege.append((1, sid, nr, a.get("data-titel", "")))
                aktuell["id"] = sid
                marker = f"<!--KAPITELSTART {sid}-->"
            else:
                sid = a.get("id") or neue_id(art)
                aktuell["id"] = sid
                marker = ""
            seite = f"abschnitt-{len(seitenregeln) + 1}"
            kurz = a.get("data-kurztitel", "")
            if art == "kapitel" and kurz:
                kurz = f"{nr} · {kurz}"
            seitenregeln.append((seite, kurz, art))
            tag = re.sub(r"\s+id=\"[^\"]*\"", "", tag)
            tag = tag[:-1] + f' id="{sid}-text" style="page: {seite}">'
            return marker + tag

        ebene, attrs, text = m.group(1), m.group(2), m.group(3)
        text = text.replace("{{buchstabe}}", aktuell["buchstabe"])
        titel = nur_text(text)
        a = attribute(attrs)
        if aktuell["art"] == "kapitel" and ebene == "h2":
            hid = a.get("id") or neue_id(titel)
            kapitel[aktuell["id"]]["themen"].append((titel, hid))
            eintraege.append((2, hid, "", titel))
        elif aktuell["art"] in ("anhang", "einleitung") and ebene == "h1":
            hid = a.get("id") or aktuell["id"]
            nummer = ""
            b = re.search(r'<span class="buchstabe">(.*?)</span>', text)
            if b:
                nummer = nur_text(b.group(1))
                titel = nur_text(text.replace(b.group(0), ""))
            eintraege.append((1, hid, nummer, titel))
        else:
            return tag
        if "id" in a:
            return tag
        return f'<{ebene}{attrs} id="{hid}">{text}</{ebene}>'

    inhalt = SECTION_ODER_UEBERSCHRIFT.sub(ersetze, inhalt)

    def deckblatt(m):
        sid = m.group(1)
        k = kapitel[sid]
        themen = "\n".join(
            f'    <li><span class="titel">{html.escape(t)}</span>'
            f'<span class="seite" data-ziel="{hid}">000</span></li>'
            for t, hid in k["themen"])
        return f"""<section class="kapitel-start">
  <div class="band">
    <img class="muster" src="../img/pattern.svg" alt="">
    <div class="marke">{KAPITEL_MARKE}</div>
    <div class="nummer">{html.escape(k['nr'])}</div>
  </div>
  <h1 id="{sid}">{html.escape(k['titel'])}</h1>
  <ul class="themen">
{themen}
  </ul>
  <div class="streifen"><span></span><span></span><span></span></div>
</section>
"""

    inhalt = re.sub(r"<!--KAPITELSTART (\S+)-->", deckblatt, inhalt)
    return inhalt, eintraege, seitenregeln, kapitel


def inhaltsverzeichnis(eintraege, seiten=None):
    seiten = seiten or {}
    zeilen = ["<ol>"]
    offen = False
    for stufe, hid, nummer, titel in eintraege:
        seite = seiten.get(hid, "000")
        link = (f'<a href="#{hid}">'
                + (f'<span class="nr">{html.escape(nummer)}</span>' if stufe == 1 else "")
                + f'<span class="titel">{html.escape(titel)}</span>'
                + '<span class="fueller"></span>'
                + f'<span class="seite">{seite}</span></a>')
        if stufe == 1:
            if offen:
                zeilen.append("</ol></li>")
            zeilen.append(f'<li class="stufe-1">{link}<ol>')
            offen = True
        else:
            zeilen.append(f'<li class="stufe-2">{link}</li>')
    if offen:
        zeilen.append("</ol></li>")
    zeilen.append("</ol>")
    return "\n".join(zeilen)


def kolumnentitel(seitenregeln):
    regeln = []
    stil = ("font: 600 6.5pt/1 var(--schrift-titel); letter-spacing: .14em; "
            "text-transform: uppercase; color: var(--text-gedaempft); "
            "vertical-align: bottom; padding-bottom: 5mm;")
    for name, titel, art in seitenregeln:
        if not titel:
            continue
        t = css_text(titel)
        regeln.append(f"@page {name}:left {{ @top-left {{ content: {t}; {stil} }} }}")
        if art == "kapitel" and HAT_QPDF:
            continue   # the right page shows the section, see kolumnen_rechts()
        regeln.append(f"@page {name}:right {{ @top-right {{ content: {t}; {stil} text-align: right; }} }}")
    return "\n".join(regeln)


def klebe_satzzeichen(text):
    """Glues colon, full stop, exclamation and question mark to the key before.

    A key is a box of its own (inline-block), so a line break could push the
    punctuation mark alone into the next line. The nowrap span keeps both
    together."""
    def satz(m):
        return f'<span class="kleb">{m.group(1)}{m.group(2)}</span>'

    return re.sub(
        r'(?<!kleb">)(<kbd\b[^>]*>[^<]*</kbd>)[ \t\u00a0\n]*([.:!?])',
        satz, text)


FEHLENDE_BILDER = set()


def ersetze_fehlende_bilder(text):
    """An <img> whose file is missing (such as a screenshot not taken yet)
    becomes a placeholder box with the file name."""
    def pruefe(m):
        tag = m.group(0)
        quelle = attribute(tag).get("src", "")
        if not quelle.startswith("../img/"):
            return tag
        if (HIER / quelle[3:]).is_file():
            return tag
        FEHLENDE_BILDER.add(quelle[3:])
        return f'<div class="bild-platzhalter">Screenshot missing: {html.escape(quelle[3:])}</div>'
    return re.sub(r"<img\b[^>]*>", pruefe, text)


def schreibe_html(inhalt, eintraege, seitenregeln, datei, sprache, titel, seiten=None):
    verzeichnis = inhaltsverzeichnis(eintraege, seiten)
    text = re.sub(r"(<nav\b[^>]*\bdata-auto\b[^>]*>)\s*(</nav>)",
                  lambda m: m.group(1) + "\n" + verzeichnis + "\n" + m.group(2), inhalt)
    seiten = seiten or {}
    text = re.sub(r'<span class="seite" data-ziel="([^"]+)">[^<]*</span>',
                  lambda m: f'<span class="seite">{seiten.get(m.group(1), "000")}</span>', text)
    text = klebe_satzzeichen(text)
    text = ersetze_fehlende_bilder(text)
    # The pages refer to the picture folder as ../img/. The HTML file is in
    # build/, so the path is right without a change.
    klasse = "" if HAT_QPDF else "ohne-qpdf"
    doc = f"""<!doctype html>
<html lang="{sprache}">
<head>
<meta charset="utf-8">
<title>{html.escape(titel)}</title>
<link rel="stylesheet" href="../css/handbook.css">
<style>
{kolumnentitel(seitenregeln)}
</style>
</head>
<body class="{klasse}">
<main>
{text}
</main>
</body>
</html>
"""
    datei.write_text(doc, encoding="utf-8")


# ------------------------------------------------------------------ Printing

def drucke(chrome, html_datei, ziel):
    with tempfile.TemporaryDirectory() as profil:
        befehl = [
            chrome, "--headless=new", "--disable-gpu", "--no-sandbox",
            f"--user-data-dir={profil}",
            "--no-pdf-header-footer", "--generate-pdf-document-outline",
            "--allow-file-access-from-files", "--virtual-time-budget=10000",
            f"--print-to-pdf={ziel}", html_datei.as_uri(),
        ]
        Path(ziel).unlink(missing_ok=True)
        # On macOS Chrome sometimes does not quit after printing. So watch the
        # log and stop Chrome after "bytes written".
        with tempfile.TemporaryFile("w+") as log:
            p = subprocess.Popen(befehl, stdout=log, stderr=subprocess.STDOUT,
                                 start_new_session=True)
            ende = time.monotonic() + CHROME_ZEITLIMIT
            fertig = False
            while p.poll() is None and time.monotonic() < ende:
                log.seek(0)
                if "bytes written to file" in log.read():
                    fertig = True
                    break
                time.sleep(0.2)
            if p.poll() is None:
                try:
                    os.killpg(p.pid, signal.SIGTERM)
                    p.wait(timeout=10)
                except (ProcessLookupError, subprocess.TimeoutExpired):
                    os.killpg(p.pid, signal.SIGKILL)
                    p.wait()
            log.seek(0)
            ausgabe = log.read()
    if not Path(ziel).exists() or not (fertig or p.returncode == 0):
        fehler(f"Chrome failed:\n{ausgabe[-4000:]}")


def vergleichbar(text):
    return re.sub(r"[^0-9A-ZÄÖÜ]", "", text.upper())


def seitenzahlen(pdf, eintraege):
    """Finds the page of each entry in the bookmarks of the PDF.
    Chrome creates a bookmark with target page for every heading (the title
    as printed, so often in capitals). The entries come in the same order as
    the bookmarks."""
    if not HAT_QPDF:
        return {}
    r = subprocess.run(["qpdf", "--json", "--json-key=pages", "--json-key=outlines", pdf],
                       capture_output=True, text=True)
    if r.returncode not in (0, 3):
        fehler(f"qpdf failed:\n{r.stderr}")
    daten = json.loads(r.stdout)
    seite_nr = {p["object"]: i + 1 for i, p in enumerate(daten["pages"])}

    lesezeichen = []

    def sammle(liste):
        for o in liste:
            dest = o.get("dest") or []
            if dest and dest[0] in seite_nr:
                lesezeichen.append((vergleichbar(o.get("title", "")), seite_nr[dest[0]]))
            sammle(o.get("kids", []))

    sammle(daten.get("outlines", []))

    seiten, i = {}, 0
    for _, hid, _, titel in eintraege:
        gesucht = vergleichbar(titel)
        for j in range(i, len(lesezeichen)):
            if gesucht and lesezeichen[j][0].endswith(gesucht):
                seiten[hid] = str(lesezeichen[j][1])
                i = j + 1
                break
    return seiten


def kolumnen_rechts(chrome, pdf, eintraege, kapitel):
    """Puts the current section (h2) on right chapter pages as running title.
    Chrome has no running headers taken from the text. So: read the page
    numbers of the headings from the finished PDF, print a header layer with
    the same number of pages and lay it on top."""
    if not HAT_QPDF:
        return
    seiten = {hid: int(s) for hid, s in seitenzahlen(pdf, eintraege).items()}
    r = subprocess.run(["qpdf", "--show-npages", pdf], capture_output=True, text=True)
    anzahl = int(r.stdout.strip())
    kopf = [""] * (anzahl + 1)
    stufe1 = [(seiten[hid], hid) for stufe, hid, _, _ in eintraege
              if stufe == 1 and hid in seiten]
    for i, (start, hid) in enumerate(stufe1):
        if hid not in kapitel:
            continue
        ende = stufe1[i + 1][0] - 1 if i + 1 < len(stufe1) else anzahl
        k = kapitel[hid]
        themen = [(seiten[h], t) for t, h in k["themen"] if h in seiten]
        for s in range(start + 1, ende + 1):
            if s % 2 == 0:
                continue   # page 1 is a right page
            aktuell = [t for anfang, t in themen if anfang <= s]
            kopf[s] = aktuell[-1] if aktuell else k["kurztitel"]
    if not any(kopf):
        return
    blaetter = "\n".join(
        f'<div class="blatt"><span>{html.escape(t)}</span></div>' for t in kopf[1:])
    ebene_html = pdf.with_suffix(".kolumnen.html")
    ebene_html.write_text(f"""<!doctype html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="../css/fonts.css">
<style>
@page {{ size: 540pt 666pt; margin: 0; }}
body {{ margin: 0; }}
.blatt {{ position: relative; height: 666pt; overflow: hidden; break-after: page; }}
.blatt span {{
  position: absolute; right: 22mm; bottom: calc(666pt - 15mm); max-width: 120mm;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  font: 600 6.5pt/1 "Noto Sans", sans-serif; letter-spacing: .14em;
  text-transform: uppercase; color: #8FA3C0;
}}
html {{ background: transparent; }}
</style></head>
<body>
{blaetter}
</body></html>
""", encoding="utf-8")
    with tempfile.TemporaryDirectory() as tmp:
        ebene = os.path.join(tmp, "kolumnen.pdf")
        ergebnis = os.path.join(tmp, "ergebnis.pdf")
        drucke(chrome, ebene_html, ebene)
        r = subprocess.run(["qpdf", str(pdf), "--overlay", ebene, "--", ergebnis],
                           capture_output=True, text=True)
        if r.returncode not in (0, 3):
            fehler(f"qpdf --overlay failed:\n{r.stderr}")
        shutil.move(ergebnis, pdf)
    ebene_html.unlink()


def lesezeichen(pdf):
    """All bookmarks of the PDF as (depth, title, page), in order. Empty without qpdf."""
    if not HAT_QPDF:
        return []
    r = subprocess.run(["qpdf", "--json", "--json-key=pages", "--json-key=outlines", str(pdf)],
                       capture_output=True, text=True)
    if r.returncode not in (0, 3):
        return []
    daten = json.loads(r.stdout)
    seite_nr = {p["object"]: i + 1 for i, p in enumerate(daten["pages"])}
    liste = []

    def sammle(knoten, tiefe):
        for o in knoten:
            dest = o.get("dest") or []
            if dest and dest[0] in seite_nr:
                liste.append((tiefe, o.get("title", ""), seite_nr[dest[0]]))
            sammle(o.get("kids", []), tiefe + 1)

    sammle(daten.get("outlines", []), 0)
    return liste


def schreibe_sprungziele(datei, eintraege, seiten, pdf):
    """The jump targets: every heading of the table of contents with its page,
    as a JSON list [{"title": "The sends", "chapter": "Input channels", "page": 42}, …].
    The title is written as in the source (not in capitals). Without qpdf there
    are no pages, and the list is empty."""
    ziele, kapitel = [], ""
    for stufe, hid, _, titel in eintraege:
        if stufe == 1:
            kapitel = titel
        if hid in seiten:
            ziele.append({"title": titel, "chapter": kapitel, "page": int(seiten[hid])})
    # Plus the subsections (h3) that are not in the table of contents: from the
    # bookmarks of the PDF, assigned to the chapter whose pages they are on.
    kapitel_ab = sorted((z["page"], z["chapter"]) for z in ziele if z["title"] == z["chapter"])
    schon = {(z["chapter"], z["title"]) for z in ziele}
    for tiefe, titel, seite in lesezeichen(pdf):
        if tiefe < 2 or not titel.strip():
            continue
        kap = next((k for s, k in reversed(kapitel_ab) if s <= seite), "")
        if kap and (kap, titel) not in schon:
            schon.add((kap, titel))
            ziele.append({"title": titel, "chapter": kap, "page": seite})
    datei.write_text(json.dumps(ziele, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def baue_sprache(chrome, sprache):
    meta = lies_meta(sprache)
    quelle = lies_seiten(sprache, meta)
    if quelle is None:
        print(f"[{sprache}] skipped: no pages in pages/{sprache}")
        return False
    if "dateiname" not in meta or "titel" not in meta:
        fehler(f"pages/{sprache}/book.json: 'dateiname' and 'titel' are missing")
    AUSGABE.mkdir(parents=True, exist_ok=True)
    html_datei = AUSGABE / f"{meta['dateiname']}.html"
    pdf_datei = AUSGABE / f"{meta['dateiname']}.pdf"
    inhalt, eintraege, seitenregeln, kapitel = verarbeite(quelle, sprache)
    titel = meta["titel"]

    # Pass 1: find the page breaks
    schreibe_html(inhalt, eintraege, seitenregeln, html_datei, sprache, titel)
    seiten = {}
    if HAT_QPDF:
        with tempfile.TemporaryDirectory() as tmp:
            probe = os.path.join(tmp, "probe.pdf")
            drucke(chrome, html_datei, probe)
            seiten = seitenzahlen(probe, eintraege)
        fehlend = [t for _, hid, _, t in eintraege if hid not in seiten]
        if fehlend:
            print(f"[{sprache}] Warning: no page number for: " + ", ".join(fehlend),
                  file=sys.stderr)
    else:
        print("Note: qpdf is missing. The table of contents has no page numbers, "
              "the right running title only shows the chapter.", file=sys.stderr)

    # Pass 2: with page numbers in the table of contents
    schreibe_html(inhalt, eintraege, seitenregeln, html_datei, sprache, titel, seiten)
    drucke(chrome, html_datei, str(pdf_datei))
    kolumnen_rechts(chrome, pdf_datei, eintraege, kapitel)
    schreibe_sprungziele(AUSGABE / f"{meta['dateiname']}-targets.json", eintraege, seiten, pdf_datei)
    if FEHLENDE_BILDER:
        print(f"Note: {len(FEHLENDE_BILDER)} picture(s) missing, replaced by placeholders: "
              + ", ".join(sorted(FEHLENDE_BILDER)), file=sys.stderr)
    print(f"{pdf_datei.relative_to(HIER)} ({len(eintraege)} entries in the contents)")
    return True


def main():
    chrome = finde_chrome()
    AUSGABE.mkdir(exist_ok=True)
    gebaut = 0
    for sprache in SPRACHEN:
        gebaut += baue_sprache(chrome, sprache)
    if not gebaut:
        fehler("nothing built")


if __name__ == "__main__":
    main()
