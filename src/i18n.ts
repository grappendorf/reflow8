// The English text is the key; every other language is a table from English to
// that language. A text missing from the table does not compile, see `Key`.
//
// The language comes from the Tauri shell (src-tauri/src/i18n.rs reads the
// system settings). In the plain browser it is ?lang=de|en or the browser's own.

const de = {
  // connection
  "Search": "Suchen",
  "Connect": "Verbinden",
  "Sign in": "Anmelden",
  "Read state": "Zustand lesen",
  "Cancel": "Abbrechen",
  "Disconnect": "Trennen",
  "Connected": "Verbunden",
  "Signing in to the mixer …": "Anmeldung am Mixer …",
  "Browser preview": "Browser-Vorschau",
  "Try the app without a mixer": "Oberfläche ohne Mixer ausprobieren",
  "Reflow 8 is starting …": "Reflow 8 startet …",
  // pairing
  "Pairing needed": "Kopplung nötig",
  "Pairing needed – choose PAIR APP on the mixer": "Kopplung nötig – am Mixer PAIR APP wählen",
  "Pairing needed: on the mixer MENU → PAIRING → PAIR APP": "Kopplung nötig: am Mixer MENU → PAIRING → PAIR APP",
  "The mixer does not know this PC (any more). This happens, for example, when a phone has been paired in the meantime.":
    "Der Mixer kennt diesen PC nicht (mehr). Das passiert zum Beispiel, wenn inzwischen das Handy gekoppelt wurde.",
  "Close the app on the phone": "Handy-App schließen",
  "Press **MENU** on the mixer": "Am Mixer **MENU** drücken",
  "Choose **PAIRING** → **PAIR APP**": "**PAIRING** → **PAIR APP** wählen",
  "Press the knob to confirm": "Drehknopf drücken zum Bestätigen",
  "The app tries again every few seconds. As soon as the mixer is in pairing mode, it continues by itself.":
    "Die App versucht es alle paar Sekunden von selbst. Sobald der Mixer im Kopplungs-Modus ist, geht es automatisch weiter.",
  // menu and about
  "Menu": "Menü",
  "Open handbook": "Handbuch öffnen",
  "About Reflow 8 …": "Über Reflow 8 …",
  "About Reflow 8": "Über Reflow 8",
  "Remote control for the **Behringer FLOW 8** digital mixer on the Linux desktop. The app controls the mixer over Bluetooth: levels, EQ, effects, monitor mixes, routing and snapshots, all on one screen.":
    "Fernbedienung für den Digitalmixer **Behringer FLOW 8** auf dem Linux-Desktop. Die App steuert den Mixer über Bluetooth: Pegel, Klangregelung, Effekte, Monitorwege, Routing und Snapshots, alles auf einem Bildschirm.",
  "connected": "verbunden",
  "not connected": "nicht verbunden",
  "Demo mode": "Demo-Modus",
  "Connection": "Verbindung",
  "Bluetooth Low Energy (“FLOW 8 LE”)": "Bluetooth Low Energy („FLOW 8 LE“)",
  "License": "Lizenz",
  "Private project, not by Behringer or Music Tribe. The Bluetooth layer comes from “FLOW 8 PC Controller” by NanamiKite (modified).":
    "Privates Projekt, nicht von Behringer oder Music Tribe. Die Bluetooth-Schicht stammt aus „FLOW 8 PC Controller“ von NanamiKite (angepasst).",
  "Open handbook (PDF, English)": "Handbuch öffnen (PDF, englisch)",
  "Close": "Schließen",
  "This build does not contain the handbook.": "Das Handbuch ist in dieser Version nicht enthalten.",
  // snapshots
  "Show or hide snapshots and routing": "Snapshots und Routing ein-/ausblenden",
  "empty": "leer",
  "Load": "Laden",
  "Save": "Speichern",
  "Rename": "Umbenennen",
  "Delete": "Löschen",
  "Double-click loads at once.": "Doppelklick lädt sofort.",
  // routing and settings
  "Routing & settings": "Routing & Einstellungen",
  "Headphones": "Kopfhörer",
  "Source: monitor instead of main": "Quelle: Monitor statt Main",
  "Tap after the fader": "Abgriff nach Fader",
  "Monitor 1/2 as a stereo pair": "Monitor 1/2 als Stereo-Paar",
  "USB: streaming instead of recording": "USB: Streaming statt Aufnahme",
  "Channel 5/6 from USB 1/2": "Kanal 5/6 von USB 1/2",
  "Channel 7/8 from USB 3/4": "Kanal 7/8 von USB 3/4",
  "BT/USB to headphones only": "BT/USB nur auf Kopfhörer",
  "Monitor after the fader (post)": "Monitor nach Fader (Post)",
  "Main output −10 dBV": "Main-Ausgang −10 dBV",
  "Monitor output −10 dBV": "Monitor-Ausgang −10 dBV",
  "Footswitch: FX mute/tap": "Fußschalter: FX Mute/Tap",
  "Layers follow the mixer": "Ebenen folgen dem Mixer",
  "Levels": "Pegel",
  "Operation": "Bedienung",
  "Program": "Programm",
  "ON": "AN",
  "OFF": "AUS",
  "Start at login (tray only)": "Beim Anmelden starten (nur im Tray)",
  "Closing the window keeps the app in the tray. Quit from the tray menu.": "Fenster schließen legt die App ins Tray. Beenden über das Tray-Menü.",
  "No tray found: closing the window quits the app.": "Kein Tray gefunden: Fenster schließen beendet die App.",
  "Device name": "Gerätename",
  // strips and detail view
  "Click: unfold the channel with all settings": "Klicken: Kanal aufklappen mit allen Einstellungen",
  "Click: fold the channel again": "Klicken: Kanal wieder zuklappen",
  "Close (Esc)": "Schließen (Esc)",
  "Channel {0}": "Kanal {0}",
  "Change the channel name (Enter applies it)": "Kanalname ändern (Enter übernimmt)",
  "Input": "Eingang",
  "Output": "Ausgang",
  "Inputs": "Eingänge",
  "Main mix": "Summe",
  "Monitor": "Monitor",
  "off": "aus",
  "Phantom power 48 V": "Phantomspeisung 48 V",
  "Invert phase": "Phase drehen",
  "Low cut on/off": "Low Cut ein/aus",
  "Low cut on": "Low Cut aktiv",
  "Show the level meter for this output": "Pegelanzeige auf diesen Ausgang legen",
  "METER": "PEGEL",
  "Level": "Pegel",
  "Preamp": "Vorverstärker",
  "Compressor": "Kompressor",
  "Frequency": "Frequenz",
  "Q factor": "Güte Q",
  "Equalizer — drag the points, wheel = Q, double-click = 0 dB": "Equalizer — Punkte ziehen, Mausrad = Güte, Doppelklick = 0 dB",
  "wheel = Q": "Mausrad = Q",
  "Reset EQ to 0 dB": "EQ auf 0 dB",
  "9-band EQ": "9-Band EQ",
  "Graphic EQ — 9 bands": "Grafik-EQ — 9 Bänder",
  "{0} — drag, Shift = fine, double-click = default": "{0} — ziehen, Shift = fein, Doppelklick = Standard",
  // effects
  "Effect": "Effekt",
  "Reverb": "Hall",
  "Effect · reverb / modulation": "Effekt · Hall / Modulation",
  "Effect · delay / modulation": "Effekt · Delay / Modulation",
  "Choose an effect": "Effekt auswählen",
  "Settings": "Einstellungen",
  "Character": "Charakter",
  "Return to": "Rückweg nach",
  "Effect return to": "Effekt-Rückweg nach",
  "This effect does not follow the tempo.": "Dieser Effekt folgt nicht dem Tempo.",
  // mini window
  "MUTED": "STUMM",
  "Open mixer": "Mixer öffnen",
  // sample data of the browser preview
  "Guitar": "Gitarre",
  "Rehearsal": "Probe",
  "Recording": "Aufnahme",
} as const;

export type Key = keyof typeof de;
type Lang = "en" | "de";

function detect(): Lang {
  const shell = (window as unknown as { __REFLOW8_LANG__?: string }).__REFLOW8_LANG__;
  const wanted = shell ?? new URLSearchParams(location.search).get("lang") ?? navigator.language;
  return wanted.toLowerCase().startsWith("de") ? "de" : "en";
}

export const lang: Lang = detect();
document.documentElement.lang = lang;

/** The text in the user's language; {0} is replaced by `arg`. */
export function t(key: Key, arg = ""): string {
  return (lang === "de" ? de[key] : key).replace("{0}", arg);
}
