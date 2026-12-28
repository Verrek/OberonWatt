# OberonWatt 0.4.0 · Decky für PS5 Bazzite

Spiel schließen, ZIP unverändert in Decky über Einstellungen → Entwickler → Installation aus ZIP laden. Das Plugin benötigt Root-Rechte für ps5-perf und die Taktgrenzen. Es ist unabhängig vom Bazzite-Projekt. Die automatisierten Tests simulieren die Hardware. Im Praxistest mit Version 0.4.0 auf einer originalen PS5 mit Bazzite lag der Verbrauch mit HOST ECO+ bei **127 W an der Steckdose**.

## HOST-Profile im Spiel

„BOOST sperren“ ausgeschaltet lassen. Eines der vier Profile antippen. Die Auswahl wird nach Bestätigung durch den Kernel für die aktuelle Steam-App-ID gespeichert. Ein bisheriges ECO-Profil aus 0.3.x wird als ECO erkannt.

| Profil | CPU maximal | GPU maximal |
| --- | ---: | ---: |
| ECO+ | 2.327 MHz | 1.250 MHz |
| ECO | 2.560 MHz | 1.625 MHz |
| Balanced | 2.560 MHz | 1.875 MHz |
| Performance | 3.200 MHz | 2.125 MHz |

Für eigene Kombinationen beide Regler einstellen und „Taktgrenzen übernehmen“ wählen. Die CPU bietet 1.600, 1.829, 1.969, 2.327, 2.560 und 3.200 MHz. Die GPU reicht in Schritten von 125 MHz von 1.250 bis 2.125 MHz. Jede Stufe muss der installierte Treiber unterstützen. Das Plugin prüft vorab die verfügbaren Frequenzen, die Mindestwerte und die Ausgangsgrenzen. CPU und GPU können weiter heruntertakten.

## Wattprofil und Rückkehr

HOST pausiert das BOOST-Wattprofil. Mit „Zurück zu … W“ wird die gespeicherte Wattwahl wieder angefordert. Ohne Wattprofil gibt „HOST-Limits aufheben“ die Taktgrenzen frei. Eine Watt-Taste wechselt direkt zum gewünschten Budget. „Profil entfernen“ löscht die Auswahl dieses Spiels einschließlich BOOST-Sperre. „BOOST sperren“ ist eine separate Option ohne Taktgrenzen. Das Firmwarebudget wirkt im BOOST. Die Wattangabe ist ein Sollwert, der Stromverbrauch an der Steckdose kann abweichen.

Steam speichert die Auswahl lokal. Beim Löschen der Websitedaten können Profile verloren gehen. Nutzer desselben lokalen Speichers teilen sich die Profile. Beim Wechsel des Steam-Hauptspiels oder beim Beenden versucht das Plugin, den vorherigen Systemzustand wiederherzustellen. Die Erkennung erfolgt alle drei Sekunden. Bei mehreren laufenden Spielen ist der angezeigte Titel maßgeblich.

## Kontrolle und Fehlerbehebung

Für HOST werden Oberon, simple_ondemand, freigegebener Boost und Ausgangsgrenzen von 3.500 und 2.230 MHz erwartet. Parallel laufende Taktregler vermeiden. Die Rückstellung kann bei einem harten Abbruch des Loaders oder bei Treiberfehlern ausbleiben. Bei Problemen Spiel beenden, Plugin deaktivieren und neu starten. Kontrolle per SSH

    cat /sys/devices/system/cpu/cpufreq/policy0/scaling_max_freq /sys/class/devfreq/ps5-gpufreq/max_freq
    sudo ps5-perf raw | grep '^owner '

Bei ECO+ sind 2327000 kHz, 1250000000 Hz und owner host zu erwarten. Nach Spielende sollten die Grenzen wieder 3500000 kHz und 2230000000 Hz sein. HOST im Leerlauf ist normal. Die Werte zeigen Obergrenzen. Zur Verbrauchsmessung dieselbe Spielszene und dasselbe FPS-Limit verwenden.

## Entwicklung

Im Plugin-Ordner npm install --legacy-peer-deps und npm run build ausführen. Tests mit node tests/frontend.mjs sowie python3 -B für jede .py-Datei unter tests. Der Build enthält Teile von @decky/api von SteamDeckHomebrew, LGPL-2.1. Lizenz und Bibliotheksquellen liegen bei. Zum Austausch der Bibliothek die Abhängigkeit ändern und neu bauen.
