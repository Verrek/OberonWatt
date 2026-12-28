# OberonWatt

Per-game CPU and GPU profiles for Decky Loader on [PS5 Bazzite](https://github.com/VivaLaVent/ps5-bazzite-deck). Independent community project for the original PS5 with Oberon power management. The plugin interface is in German.

**[Download the Decky installer ZIP for v0.4.0](./OberonWatt-0.4.0.zip?raw=true)** · [German instructions](OberonWatt/README.md)

## Install

1. Close running games. Download the installer linked above. Keep the ZIP intact.
2. In Decky settings, enable developer mode and use **Install Plugin from ZIP**. Select the downloaded file.
3. Start a game and open OberonWatt in Quick Access. Confirm the game title before applying a profile.

This plugin runs as root. Review [main.py](OberonWatt/main.py) before installing. It requires the PS5-specific ps5-perf tool and kernel interfaces. Version 0.4.0 has passed simulated tests. In a test on an original PS5 running Bazzite, the console drew **127 W at the wall** with HOST ECO+ enabled.

## Choose a profile

Leave **BOOST sperren** off for HOST profiles. Pick a preset or adjust the sliders and select **Taktgrenzen übernehmen**. These are maximum frequencies. Both processors can clock down under light loads.

| HOST profile | CPU ceiling | GPU ceiling |
| --- | ---: | ---: |
| ECO+ | 2,327 MHz | 1,250 MHz |
| ECO | 2,560 MHz | 1,625 MHz |
| Balanced | 2,560 MHz | 1,875 MHz |
| Performance | 3,200 MHz | 2,125 MHz |

The 48 slider combinations depend on the frequencies exposed by your kernel. HOST requires the oberon and simple_ondemand governors, boost permission and initial CPU/GPU limits of 3,500/2,230 MHz. Avoid other clock controllers while using OberonWatt.

Alternatively, select a BOOST graphics budget of 90, 110, 130, 150 or 173 W. This is a firmware request during BOOST. Wall power can differ. HOST pauses the budget. Select **Zurück zu … W** to return to the saved budget or **Profil entfernen** to clear this game's profile.

## Storage and recovery

Profiles are saved by Steam App ID in local web storage. Clearing Steam website data can erase them. The plugin checks Steam's main running game every three seconds and attempts to restore previous settings at game exit. A hard loader crash or driver failure can leave limits in place. If that happens, close the game, disable the plugin and reboot. Check the system using `sudo ps5-perf status`.

## Build and test

From the repository root with Node.js, npm and Python 3 installed.

```sh
cd OberonWatt
npm install --legacy-peer-deps
npm run build
node tests/frontend.mjs
for test in tests/*.py; do python3 -B "$test" || exit 1; done
```

The packaged frontend includes code from @decky/api. See the [bundled license](OberonWatt/LICENSE-decky-api.txt) and [library source](OberonWatt/tests/decky-api-source).

## Verify the installer

SHA-256 for OberonWatt-0.4.0.zip

```
c550536b60141b8064c2816c0850505fa1c6d3470a757d03541282cd4b199637
```
