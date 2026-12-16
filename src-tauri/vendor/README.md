# Adopted code: FLOW 8 PC Controller

The four crates in this folder come from the project
[FLOW 8 PC Controller](https://github.com/NanamiKite/FLOW-8-PC-Controller) by NanamiKite.
Licence: GPL-3.0-only (`LICENSE-GPL-3.0.txt`). Adopted revision: see `UPSTREAM_COMMIT`.

| Crate | Task | Changed |
|---|---|---|
| `flow8-model` | data model of the mixer | no |
| `flow8-protocol` | packing and reading Bluetooth messages | yes |
| `flow8-core` | state, commands, queue | yes |
| `flow8-ble` | Bluetooth connection (btleplug) | yes |

## Changes for Reflow 8 (since 28 November 2026)

**flow8-protocol**
- Extra bytes at the end of a message are no longer an error.
- Only the lowest bit counts for yes/no values.
- Pan and EQ values are limited to the valid range.
- New command for the headphone level.

**flow8-core**
- The headphone level is read and set.
- The level meter of the monitor mixes is mono.
- Invalid snapshot numbers count as “none loaded”.
- Late echoes of the mixer no longer overwrite the newest value while dragging on the EQ (with a test).

**flow8-ble**
- Windows parts (DirectHCI) removed.
- Connects only to the control device, never to the audio device of the mixer.
- Bluetooth connections left hanging are closed before searching.
