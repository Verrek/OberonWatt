# OberonWatt 0.9.0-alpha.2 · PS5 Bazzite

Spiel schließen und die ZIP unverändert in Decky über Einstellungen → Entwickler → Installation aus ZIP laden. Das Plugin benötigt Root-Rechte für ps5-perf und die Taktgrenzen. Diese Alpha wurde mit simulierten Geräten getestet. Die Prüfung auf einer echten PS5 steht aus.

## Automatik unter ECO+

Bei aktiver Gamescope-Messung prüft die Automatik auch tiefere HOST-Grenzen. Sie nutzt ausschließlich vom Treiber gemeldete Stufen oberhalb oder auf dem aktuellen Minimum. Die GPU kann in 125-MHz-Schritten bis 500 MHz sinken. Unterhalb von 2327 MHz kann die CPU 1969, 1829, 1600, 1280 und 800 MHz testen. Fehlende Zwischenstufen werden beim Absenken nicht übersprungen. Die manuellen Profile bleiben unverändert.

Unter ECO+ braucht ein weiterer Schritt vier geeignete Messfenster, in der Regel etwa zwölf Sekunden. Ein misslungener Test führt zur vorherigen Kombination zurück. Bei anhaltend deutlichem FPS-Verlust kann die Regelung pro Achse direkt zur ECO+-Grenze zurückkehren. Bei einem Neustart werden gelernte Werte mindestens auf 2327/1250 MHz angehoben. Die tieferen Stufen wurden mit simulierten Geräten getestet. Ihre Eignung im Spiel hängt von Szene und Hardware ab.

## Sparversuche bei begrenzten FPS

Steam behält die Kontrolle über das FPS-Limit. OberonWatt wertet die Gamescope-Messungen aus. Vier aufeinanderfolgende Fenster mit 99 bis 101 % des Ziels erlauben einen ersten Test, wenn die P95-Bildzeiten im Mittel höchstens 116 % des Budgets betragen und einzeln höchstens 124 %. Bei 60 FPS entspricht das 59,4 bis 60,6 FPS und im Mittel höchstens 19,33 ms.

Die Automatik senkt die GPU-Grenze um höchstens 125 MHz. Nach zwei neuen Messfenstern (etwa sechs Sekunden) kann die nächste Stufe folgen. Der P95-Mittelwert darf dabei höchstens 8 % über der ersten Referenz und höchstens bei 118 % des Budgets liegen. Bei deutlichem Leistungsverlust kann die Kurzzeitmessung den Test vorzeitig abbrechen. Die CPU wird separat über vier Fenster geprüft. Nach einem erfolgreichen Test speichert die Automatik das bestätigte Taktpaar pro Spiel und FPS-Ziel.

Auch vier Fenster mit mindestens 10 % FPS-Reserve und guter Bildzeit erlauben einen Test. Nach einem gespeicherten Fehlversuch sind bei laufendem Gamescope zum Beispiel sechs Fenster mit mindestens 5 % Reserve und zuletzt mindestens 10 % ausreichend, wenn P95 im Zeitbudget liegt. Bei stabil begrenzten FPS sind es zwölf ruhige Fenster. Eine laufende Sperre nach einem fehlgeschlagenen Versuch gilt weiterhin. Ein wiederholter Fehlschlag innerhalb von zwei Minuten verhindert eine vorzeitige Freigabe. Die Anzeige nennt Wartezeiten in Sekunden oder zählt gültige Messfenster. Die Spalte reason protokolliert auch Regelentscheidungen bei slow und up.

Steam still sets the frame limit. Four stable Gamescope windows near the target allow a single lower clock trial. Failed trials have longer waits. The panel shows remaining cooldowns or sample counts. The CSV reason column includes decisions for slow and up events.

## Verbrauchsvergleich in 0.8

Die Automatik vergleicht bestätigte HOST-Obergrenzen getrennt für jedes Spiel und FPS-Ziel. Unter Erweitert stehen die Zahl der aktuellen Messfenster, die Anzahl gemessener Taktpaare und gegebenenfalls ein sparsamer Startwert. Der Wattwert dort ist ein historischer Sensorwert. Die Live-Anzeige oben bleibt davon unabhängig.

Jede Schätzung braucht zwei Blöcke mit je drei frischen Gamescope-Messungen und gültigen CPU- und GPU-Sensorwerten. Mindestens 99 % des FPS-Ziels und P95 bis 105 % des Bildzeitbudgets sind nötig. Die Blockmediane dürfen bei den FPS höchstens 5 % und bei der Leistung höchstens 10 % voneinander abweichen. BOOST, Beobachtung und laufende Spartests sind ausgeschlossen.

Bei ähnlichen FPS (bis 5 % Unterschied) und höchstens 5 % schlechterer P95 darf ein Taktpaar mit mindestens 5 % und mindestens 2 W weniger Leistung als Startwert dienen. Ein vorhandener stabiler Startwert bleibt die Referenz. Szenenwechsel können den Vergleich beeinflussen. Die Werte sind keine Messung an der Steckdose. Das Verfahren garantiert kein Verbrauchsminimum.

Beim nächsten Automatikstart prüft das Plugin die verfügbaren Taktstufen. Bei zu wenig Leistung greift die normale Regelung und verwirft die betroffene Verbrauchsschätzung beim Hochschalten. Die Messdaten werden lokal gespeichert und nach 24 Stunden bei erneuter Auswertung ignoriert. Unter Erweitert lässt sich der Verbrauchsvergleich für das aktuelle Ziel löschen. Manuelle Profile und die bisherigen stabilen Werte bleiben erhalten.

In Advanced, the power comparison tracks stable HOST clock pairs for each game and FPS target. Six fresh windows are required per estimate. A more efficient pair can be used at the next automatic start if FPS and frame times are comparable and sensor power is at least 5% and 2 W lower. The data expires after 24 hours. Clearing power history leaves manual profiles and the last stable pair intact.

## Wiederaufnahme bei bestehenden HOST-Grenzen

Wenn OberonWatt beim Start bereits gesetzte HOST-Grenzen erkennt, bleibt die Automatik zunächst pausiert. Das FPS-Ziel bleibt gespeichert. Bei einem bekannten Taktpaar wie 2327/1250 MHz erscheint „HOST übernehmen · Automatik starten“ über dem Regler. Falls kein Ziel aktiv ist, zuerst den FPS-Regler einstellen. Nur übernehmen, wenn kein anderer Taktregler aktiv ist und die Grenzen ersetzt werden dürfen. Der Wert allein belegt nicht, wer ihn gesetzt hat.

Bei Bestätigung prüft das Plugin erneut beide Grenzen und den Schutzstatus. Die Automatik übernimmt die Regelung und verwendet bei Freigabe die Standardgrenzen 3500/2230 MHz. Bei Abweichungen oder einer Schutzsperre kann die Übernahme oder Rückstellung ausbleiben. Bei erneutem Verlust des Plugin-Zustands ist eine erneute Bestätigung erforderlich.

If HOST limits are already set, select an FPS target and use “Take over HOST · Start auto” only if no other controller is active. This replaces the displayed limits and releases to 3500/2230 MHz. Protection checks still apply.

## 0.7 im Game Mode

„Für diese Sitzung pausieren“ lädt die manuelle Einstellung und behält den Autostart. „Fortsetzen“ oder der nächste Spielstart aktiviert die Regelung erneut. „Aus“ und „Stoppen“ deaktivieren den Autostart. Haken bei festen Profilen erscheinen nur im manuellen Betrieb.

Unter Erweitert stehen die mittleren FPS sowie der Anteil gültiger Messfenster mit mindestens 99 % des Ziels und der Anteil mit BOOST. Die Statistik beginnt bei Regelstart oder Zielwechsel neu. Die Werte sind keine zeitgewichteten Durchschnittswerte. Ein Zielwechsel im BOOST führt zuerst zurück zu HOST.

Im regulären Messpfad testet die Automatik nach fünf Messfenstern zwischen 95 und knapp 99 % des Ziels eine höhere Stufe, sofern verfügbar. Bleibt die Leistung knapp unter Ziel und bringt der Test über zwei Fenster keinen Vorteil, nimmt sie ihn zurück. Nach zwei regulären GPU-Erhöhungen ohne klaren Gewinn prüft sie bevorzugt die CPU. Das ist eine Heuristik, Szenenwechsel können das Ergebnis beeinflussen.

Pro App und Ziel speichert OberonWatt zusätzlich zum letzten stabilen Takt den letzten fehlgeschlagenen Spartest lokal. Beim erneuten Start innerhalb von 24 Stunden braucht dieselbe Kombination länger stabile Werte oder deutliche Reserve. „Profil entfernen“ löscht diese Daten. Die Bestätigung von Taktänderungen läuft in einem separaten Thread.

Kurzer Praxistest mit RoboCop bei 48 FPS in Steam und OberonWatt. Im Spiel pausieren und fortsetzen, dann das Spiel einmal neu starten. Automatik und Ziel sollten ohne manuelle HOST-Auswahl zurückkehren. Bei einer Schutzmeldung zuerst den Status prüfen.



Bei fehlenden aktuellen Gamescope-Daten verschwindet die FPS-Zahl bis zur nächsten gültigen Messung. Die Anzeige übernimmt keinen älteren 2,5-Sekunden-Mittelwert. Steam begrenzt weiterhin die FPS.

Bei „Warte auf Freigabe“ zeigt OberonWatt den betroffenen Statuswert. Nach einer vorübergehenden Sperre sind zwei gültige Prüfungen mit mindestens 2,5 Sekunden Abstand für die Rückkehr erforderlich. Bei aktivem Temperaturschutz bleibt die Automatik angehalten. Bei einem Firmwarefehler (faulted=1), externer BOOST-Sperre oder konkurrierenden Taktänderungen die Ursache klären und das Profil anschließend bewusst neu auswählen. Keine Schutzschalter übersteuern. Bei aktiver Schutzsperre kann auch das Zurücksetzen beim Entladen ausbleiben.

**CPU- und GPU-Leistung** steht direkt unter den FPS und wird bei geöffnetem Menü etwa jede Sekunde aktualisiert. Die beiden oberon_rails-Werte werden nacheinander erfasst. Sie sind keine Gesamtleistung der Konsole und haben keinen Einfluss auf die Regelung. Ein Strich steht für einen nicht verfügbaren Kanal.

## Schnellstart mit RE9

1. Zusätzliche MangoHud-Startoptionen für die Messung entfernen. Andere Startoptionen beibehalten. Im Game Mode liefert Gamescope die Bildzeiten.
2. In Steam das gewünschte FPS-Limit einstellen. In OberonWatt am Regler dasselbe Ziel wählen. Ein festes Profil ist dafür unnötig. Aus wählt die vorherige manuelle Einstellung oder gibt die Grenzen frei.
3. Etwa eine Minute in einer ruhigen Szene spielen. Bei gleichmäßigen Bildzeiten kann nach zehn Messungen die GPU-Grenze sinken. Bei schlechteren Werten wird der Versuch zurückgenommen. Das Steam-Limit bleibt unverändert.
4. Spiel schließen und neu starten. Ziel und Automatik sollten ohne Öffnen des Menüs wieder aktiv werden. Unter Erweitert sind die Diagnose und manuelle Profile verfügbar. Nur beobachten ändert keine Takte und gilt für eine Sitzung. Im Beobachtungsmodus ändert der Regler nur das Vergleichsziel.

Für neue Spiele ist die Automatik aus. Mit dem ersten Ziel wird sie für die Steam-App-ID aktiviert. Die Automatik übernimmt passende Alpha-11-Einstellungen. Sie startet mit einem vorhandenen Standardprofil oder ECO und prüft zuletzt stabile Obergrenzen gegen die vom Treiber gemeldeten Stufen. Die Auswahl eines manuellen Profils beendet die Automatik. Die separate BOOST-Sperre muss vor dem Start ausgeschaltet sein.

## Regelung

Gamescope aktualisiert die Anzeige alle 250 ms. Die schnelle Regelung nutzt 500 ms Bildzeiten und prüft bei geschlossenem Menü zweimal pro Sekunde. Nach bestätigter Quelle reicht unter 80 % des FPS-Ziels ein Fenster mit P95 über 110 % des Zeitbudgets. Zwischen 80 und unter 95 % müssen zwei Fenster mit P95 über 104 % folgen. Zwischen 95 und unter 98 % sind fünf Fenster mit P95 über 101,5 % erforderlich. Die schnelle Regelung darf nur HOST erhöhen oder einen Sparversuch zurücknehmen. Bei einem Zielwechsel in HOST bleibt die bestätigte Quelle erhalten.

Bei einer Zielerhöhung und weniger als 75 % des Ziels sind sechs Sekunden lang weitere HOST-Anhebungen frühestens alle 500 ms möglich. BOOST behält seine eigenen Wartezeiten.

Nach Senken des Ziels prüft die Regelung bis zu sieben Sparschritte innerhalb von 30 Sekunden. Nach vier Schritten sind mindestens 10 % FPS-Reserve und eine P95-Bildzeit innerhalb des Zielbudgets nötig. Bei aktivem Steam-Limit kann die längere Prüfung deshalb weiterhin nötig sein. Bei 1250 MHz GPU kann nach zwei solchen Messfenstern ein CPU-Test ohne gespeicherten Wert folgen. Bei einem Einbruch wird die letzte Stufe zurückgenommen. Reguläre Prüfungen erfolgen alle drei Sekunden. Das externe Steam-Limit bei einem Zielwechsel ebenfalls anpassen. BOOST und der ältere CSV-Eingang bleiben bei den längeren Messungen.

## Diagnose

Unter Erweitert → Diagnose als CSV speichern werden bis zu 960 Einträge des aktuellen Spiels im vorhandenen Ordner ~/Downloads des Benutzers ps5 gespeichert. Vor Spielende exportieren. Die App-ID steht im Dateinamen. Es gibt keinen automatischen Upload. Die Zeit ms zählt ab dem ersten Ereignis. target steht für Zieländerung, sample für kurze Messungen, slow für reguläre Messungen, up für eine schnelle Anhebung, request für angeforderte Grenzen und confirmed für bestätigte Grenzen. rpc_ms zeigt die Antwortdauer. reason enthält den Fehlergrund, sofern verfügbar. cpu_w und gpu_w enthalten die letzten Sensorwerte, höchstens 3,25 Sekunden alt. Im Hintergrund wird bei laufender Automatik etwa alle drei Sekunden gemessen. Die MHz-Werte sind Obergrenzen. Null in unbenutzten Feldern bedeutet keine Angabe.

Das Plugin variiert einzelne CPU- und GPU-Obergrenzen anhand von FPS und P95-Bildzeit. Es misst keine Energie. 99 % GPU-Auslastung verhindert keinen Spartest. Die Automatik verwendet maximal 3200/2000 MHz im HOST-Modus. Messausfälle setzen sie auf die Startgrenzen zurück. Bei vorübergehend fehlenden Taktstufen sind bis zu vier Wiederholungen möglich. Bei Konflikten pausiert die Automatik. Andere Taktregler beenden und nach Prüfung das Spiel neu starten.

BOOST ist für neue Spiele ausgeschaltet. Bei Freigabe und sechs Sekunden unter 95 % des Ziels am HOST-Maximum kann die Automatik 173 W GPU-Budget anfordern. Sie prüft nach frühestens 15 Sekunden die Rückkehr zu HOST. Bei geringem Gewinn unterhalb des Ziels wartet sie zwei Minuten vor dem nächsten Versuch. Bei fortlaufender Messung ist nach spätestens 90 Sekunden ein HOST-Test vorgesehen. Ein unter dem Ziel liegendes externes FPS-Limit kann zu unnötigem Hochtakten führen.

## English quick start

Close the game and install this ZIP through Decky. Remove extra MangoHud logging options. Set the frame limit in Steam, then select the same target in OberonWatt. This starts automatic clock control for the current game. Off restores manual settings. Pause for this session preserves automatic startup. Resume or relaunch to restart. Off disables automatic startup. The current run statistics show mean FPS and fractions of valid samples on target (at least 99%) or in BOOST. The last unsuccessful saving step per game and target is remembered for up to 24 hours on restart. Advanced contains diagnostics, manual controls, optional BOOST and language selection. The interface follows Steam by default. Gamescope refreshes every 250 ms in the panel. HOST checks for drops twice a second in the background. Lowering the target allows up to seven faster saving trials, with 10% FPS headroom and P95 within budget required after the fourth. Use Advanced → Save diagnostics as CSV before exiting the game to export the last 960 events including available rail power and error details to ~/Downloads. Saving and BOOST decisions still use the longer window. This alpha has only been tested with simulated hardware.

CPU and GPU power readings refresh about once per second below the FPS line while the panel is open. Values are separate, exclude other console components and never drive the controller. After temporary protection clears, two healthy policy checks are required. Firmware faults require manual review.

## HOST-Profile im Spiel

„BOOST sperren“ ausgeschaltet lassen. Eines der vier Profile antippen. Die Auswahl wird nach Bestätigung durch den Kernel für die aktuelle Steam-App-ID gespeichert. Ein bisheriges ECO-Profil aus 0.3.x wird als ECO erkannt.

| Profil | CPU maximal | GPU maximal |
| --- | ---: | ---: |
| ECO+ | 2.327 MHz | 1.250 MHz |
| ECO | 2.560 MHz | 1.625 MHz |
| Balanced | 2.560 MHz | 1.875 MHz |
| Performance | 3.200 MHz | 2.000 MHz |

Für eigene Kombinationen beide Regler einstellen und „Taktgrenzen übernehmen“ wählen. Die CPU bietet 1.600, 1.829, 1.969, 2.327, 2.560, 3.200 und 3.500 MHz. Die GPU reicht in Schritten von 125 MHz von 1.250 bis 2.125 MHz. Jede Stufe muss der installierte Treiber unterstützen. Das Plugin prüft vorab die verfügbaren Frequenzen, die Mindestwerte und die Ausgangsgrenzen. CPU und GPU können weiter heruntertakten.

## Wattprofil und Rückkehr

HOST pausiert das BOOST-Wattprofil. Mit „Zurück zu … W“ wird die gespeicherte Wattwahl wieder angefordert. Ohne Wattprofil gibt „HOST-Limits aufheben“ die Taktgrenzen frei. Eine Watt-Taste wechselt direkt zum gewünschten Budget. „Profil entfernen“ löscht die Auswahl dieses Spiels einschließlich BOOST-Sperre. „BOOST sperren“ ist eine separate Option ohne Taktgrenzen. Das Firmwarebudget wirkt im BOOST. Die Wattangabe ist ein Sollwert, der Stromverbrauch an der Steckdose kann abweichen.

Steam speichert die Auswahl lokal. Beim Löschen der Websitedaten können Profile verloren gehen. Nutzer desselben lokalen Speichers teilen sich die Profile. Beim Wechsel des Steam-Hauptspiels oder beim Beenden versucht das Plugin, den vorherigen Systemzustand wiederherzustellen. Die Erkennung erfolgt alle drei Sekunden. Bei mehreren laufenden Spielen ist der angezeigte Titel maßgeblich.

## Kontrolle und Fehlerbehebung

Für HOST werden Oberon, simple_ondemand, freigegebener Boost und Ausgangsgrenzen von 3.500 und 2.230 MHz erwartet. Parallel laufende Taktregler vermeiden. Die Rückstellung kann bei einem harten Abbruch des Loaders oder bei Treiberfehlern ausbleiben. Bei Problemen Spiel beenden, Plugin deaktivieren und neu starten. Kontrolle per SSH

    cat /sys/devices/system/cpu/cpufreq/policy0/scaling_max_freq /sys/class/devfreq/ps5-gpufreq/max_freq
    sudo ps5-perf raw | grep '^owner '

Bei ECO+ sind 2327000 kHz, 1250000000 Hz und owner host zu erwarten. Nach Spielende sollten die Grenzen wieder 3500000 kHz und 2230000000 Hz sein. HOST im Leerlauf ist normal. Die Werte zeigen Obergrenzen. Zur Verbrauchsmessung dieselbe Spielszene und dasselbe FPS-Limit verwenden.

## Entwicklung

Im Plugin-Ordner npm install --legacy-peer-deps und npm run build ausführen. Tests mit node für jede .mjs-Datei und python3 -B für jede .py-Datei unter tests. Der Build enthält Teile von @decky/api von SteamDeckHomebrew, LGPL-2.1. Lizenz und Bibliotheksquellen liegen bei. Zum Austausch der Bibliothek die Abhängigkeit ändern und neu bauen.

