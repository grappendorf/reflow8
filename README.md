# Reflow 8

A remote control for the Behringer FLOW 8 digital mixer on the Linux desktop. The app controls the mixer over Bluetooth and shows all channels on one screen, without a phone and without a USB cable.

> Unofficial, private project. It is not affiliated with Behringer or Music Tribe, and they neither support nor review it. “Behringer” and “FLOW 8” are trademarks of their owners and are used here only to name the matching device.

![Main window of Reflow 8 with sample data](handbook/img/screens/main-window.png)

## What the app can do

- **Mixing:** fader, gain, pan, mute, solo, low cut, compressor and sends for all inputs
- **Sound:** 4-band EQ per input, 9-band EQ per output, with points you can drag on the curve
- **Effects:** both effect units with all presets, parameters and tap tempo
- **Outputs:** main mix, two monitor mixes, headphones, limiter, delay, routing
- **Snapshots:** load and save mixes in the mixer
- **Tray:** mini fader for the main mix at the KDE panel, autostart if you like
- **Connection:** connects by itself once paired
- **Languages:** German on a German system, English everywhere else

The handbook (PDF, in the app under “Open handbook”) explains how to use everything and what the controls do inside the mixer. It is in English only.

## Build and run

Requirements: Linux with BlueZ, Rust, Node.js with pnpm, the [system packages for Tauri 2](https://v2.tauri.app/start/prerequisites/). The handbook also needs Python 3 and Chrome or Chromium.

| Command | Effect |
|---|---|
| `scripts/start.sh` | starts the app from the project |
| `scripts/start.sh dev` | development mode, reloads changes at once |
| `scripts/build.sh` | builds the handbook and `dist-appimage/Reflow8.AppImage` |
| `scripts/install.sh` | installs to `~/Applications`, with a start menu entry |
| `scripts/install.sh --uninstall` | removes everything again |
| `scripts/handbook.sh` | builds only the handbook |

Pair the mixer the first time: on the mixer `MENU` → `PAIRING` → `PAIR APP`, then connect in the app.

The app is developed and used on Arch Linux with KDE Plasma (Wayland). Other environments are not tested.

## Languages

The app follows the system language (`LANGUAGE`, `LC_ALL`, `LC_MESSAGES`, `LANG`, in the usual order). The texts are in two places:

- `src/i18n.ts` for the user interface. The English text is the key, the table holds the German one.
- `tr("English", "German")` in `src-tauri/src/` for the tray and the status messages.

To try the other language: `LANGUAGE=en scripts/start.sh`.

## What is new and what was adopted

**Newly developed** for this project, with AI (Claude Code) following the instructions and tests of a human:

- the entire user interface (`src/`: React, TypeScript, own design)
- the program around it (`src-tauri/src/`: Tauri, tray, mini window, automatic connecting, help with pairing); for the exception see below
- the app icon, the scripts and the texts of the handbook

**Adopted** from [FLOW 8 PC Controller](https://github.com/NanamiKite/FLOW-8-PC-Controller) by NanamiKite (GPL-3.0):

- the Bluetooth and protocol layer in `src-tauri/vendor/`. It was modified; the changes are listed in [`src-tauri/vendor/README.md`](src-tauri/vendor/README.md).
- the handling of session and command queue in `src-tauri/src/lib.rs` follows the desktop app of that project; some lines are identical.

Reflow 8 would not exist in this form without that work. Thank you!

**Looked at, but no code adopted:**

- [cou645/flow-8-midi](https://github.com/cou645/flow-8-midi) (GPL-3.0), whose description of the protocol helped with the headphone level
- [abelroes/flow-8-midi](https://github.com/abelroes/flow-8-midi) (GPL-3.0)
- [LetsKetchup/flow8-web-remote](https://github.com/LetsKetchup/flow8-web-remote) (GPL-3.0)
- [repentov-dev/FLOW8](https://github.com/repentov-dev/FLOW8)
- [arkus1972/flow8-control](https://github.com/arkus1972/flow8-control)

## Relation to the manufacturer

The project contains no program code, images, logos, firmware or documents by Behringer.

- **Protocol:** To be able to talk to the mixer, the Bluetooth protocol was checked against the behaviour of the device and the manufacturer’s Android app. Only facts needed for communication come from there, such as message layout and value ranges.
- **Names:** The names of effects and their switches (for example “Cathedral” or “Ping Pong”) match those of the mixer, so that you recognise them.
- **Handbook:** Technical data comes from the manufacturer’s quick start guide, the texts are our own. All screenshots show Reflow 8.

## Components used

| Component | Purpose | Licence |
|---|---|---|
| [Tauri](https://tauri.app) | window and packaging | MIT or Apache-2.0 |
| [React](https://react.dev) | user interface | MIT |
| [btleplug](https://github.com/deviceplug/btleplug) | Bluetooth | MIT, Apache-2.0 and BSD-3-Clause |
| [ksni](https://github.com/iovxw/ksni) | tray icon | Unlicense |
| [zbus](https://github.com/z-galaxy/zbus) | talking to KDE | MIT |
| Noto Sans, IBM Plex Mono | fonts in the handbook | [SIL OFL 1.1](handbook/fonts/) |

The complete list is in `src-tauri/Cargo.lock` and `pnpm-lock.yaml`.

## Layout

| Path | Content |
|---|---|
| `src/` | user interface |
| `src-tauri/src/` | program core, tray, window placement |
| `src-tauri/vendor/` | adopted Bluetooth and protocol layer |
| `handbook/` | sources of the handbook |
| `scripts/` | start, build, install |

## Licence

GPL-3.0-only, see [`LICENSE`](LICENSE). This is mandatory because the adopted Bluetooth layer is under this licence. Anyone who passes the app on must also make the source code available. Use at your own risk, without any warranty.
