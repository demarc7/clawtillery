# Clawtillery für Unreal Engine auf Windows

**Deutsch** · [English](README.en.md) · [Changelog in English](CHANGELOG.en.md) · [Report a bug](https://github.com/demarc7/clawtillery/issues/new?template=bug.yml) · [Suggest a feature](https://github.com/demarc7/clawtillery/issues/new?template=feature.yml)

**[Spiel für Windows herunterladen](https://github.com/demarc7/clawtillery/releases) · [Changelog](CHANGELOG.md) · [Spielidee einreichen](https://github.com/demarc7/clawtillery/issues/new?template=wunsch.yml) · [Fehler melden](https://github.com/demarc7/clawtillery/issues/new?template=fehler.yml)**

Clawtillery ist ein rundenbasiertes 3D-Artilleriespiel für Windows. Zwei bis vier Katzenteams kämpfen auf 21 Karten. Spiel lokal gegen Bots, mit Freunden an einem PC oder online per Einladung.

## Schnellstart

**Lokale Testfassung im Quellcode** · Auf der Startseite öffnet **G** den Schießstand, **J** den Wochenwurf und **H** die Hofmeisterschaft für zwei Teams an einem PC. **F5** wiederholt einen Übungsschuss mit gleichem Wind und Gelände. **Pos1** führt aus der Match-Einrichtung zurück zur Startseite. Der unten verlinkte öffentliche Download ist noch die vorige Version.

[Windows-ZIP herunterladen](https://github.com/demarc7/clawtillery/releases/download/v0.1.0-20261231-111251/Clawtillery-Win64.zip), komplett entpacken und **ClawtilleryUE.exe** starten. Mit **O → L** wechselst du zwischen Deutsch und Englisch. Für Updates drückst du **F2 → U**.

**Neu im Spiel** · Zweimal kurz die Leertaste drücken und die Katze macht einen Rückwärtssalto. Lokale Partien zeigen besondere Treffer noch einmal. Mit S speicherst du die Szene, mit Tab und R siehst du sie wieder.

## Anleitungen und Feedback

| Deutsch | English |
| --- | --- |
| [Steuerung und Spielregeln](Tools/Spielen.txt) | [Controls and rules](Tools/Spielen.en.txt) |
| [Teams, Katzen und Stimmen](Tools/Teams.txt) | [Teams, cats and voices](Tools/Teams.en.txt) |
| [Updates und Profile](Tools/Versionen.md) | [Updates and profiles](Tools/Versionen.en.md) |
| [Hinweise zur Testversion](Tools/Neu.txt) | [Playtest notes](Tools/Neu.en.txt) |
| [Testbogen für vier Spieler](Tools/Spieltest70.md) | [Four-player feedback sheet](Tools/Spieltest70.en.md) |
| [Prüfliste zur Veröffentlichung](Tools/Freigabe77.md) | [Release checklist](Tools/Freigabe77.en.md) |
| [Prüfung der Familienpakete](Tools/Redaktion77.md) | [Family voice pack review](Tools/Redaktion77.en.md) |
| [Katzenmodelle und Mimik](Tools/CatArt/README.md) | [Cat models and facial animation](Tools/CatArt/README.en.md) |

## Für die Testrunde

1. Unter [Releases](https://github.com/demarc7/clawtillery/releases) das Paket **Clawtillery-Win64.zip** auswählen und vollständig in einen eigenen Ordner entpacken. Die automatisch erzeugten Quellarchive sind für die Entwicklung gedacht.
2. Im entpackten Ordner **ClawtilleryUE.exe** starten. Auf schwächeren Grafikkarten **Clawtillery-Low.cmd** verwenden. Bei einem Update zuerst die [Anleitung zur Profilübernahme](Tools/Versionen.md) lesen.
3. Wenn du eine Idee hast, schau in die [bestehenden Vorschläge](https://github.com/demarc7/clawtillery/issues?q=is%3Aissue+label%3Aenhancement). Mit 👍 unterstützt du einen Wunsch. Über einen Kommentar kannst du ein Beispiel oder eine Ergänzung dazu schreiben.
4. Über [Neues Issue](https://github.com/demarc7/clawtillery/issues/new/choose) kannst du einen eigenen Wunsch oder einen Fehler melden. Beschreibe am besten eine konkrete Spielsituation.

Die Downloadseite und das Spiel sind frei zugänglich. Für einen Beitrag auf GitHub brauchst du ein GitHub-Konto. Die Beiträge sind öffentlich. Entferne Raumcodes, E-Mail-Adressen und andere private Informationen auch aus Screenshots und Videos.

**[Windows-Version v0.1.0-20261231-111251](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261231-111251)** · Die portable Vorabversion für Windows enthält 21 Karten und verwendet Unreal Engine 5.7.4. Online spielen zwei bis vier Menschen auf Einladung eines Hosts.

Mit **F1 → F1** wählst du **Low, Mittel oder Ultra**. Die Auswahl gilt ab dem nächsten Start. „Mittel“ behält die Details der Spielwelt bei und entlastet die Grafikkarte. Eine gespeicherte Wahl von „Flüssig“ erscheint jetzt als „Low“.

Mit **O** öffnest du die Einstellungen für Sprache, Maus, Ton und Kamera. Klicke oben rechts auf **English** oder drücke **L**. Mit **Deutsch** oder erneut **L** wechselst du zurück. Das Spiel speichert deine Wahl unter `uiLanguage` in `Clawtillery.json` (Werte `de` und `en`). Die Stimmen und ihre Untertitel hängen vom gewählten Sprachpaket ab. Die Mausempfindlichkeit reicht bis **6,00**. Mit **X** stellst du den Standardwert **1,00** wieder her. Alle Änderungen an Kamera, Karten und Online-Spiel findest du im [Changelog](CHANGELOG.md).

### Neu in Hirnsdorf – von der B54 bis zur Tankstelle

Öffne mit **F2** die Spielauswahl und blättere mit den Pfeilen zu den beiden neuen Karten. Beide sind dem Straßenbild von Hirnsdorf nachempfunden.

| B54 Hirnsdorf | Tankstelle Feistritztal |
| --- | --- |
| [![Säulenvilla, gelbes Haus, Gartentor und Stadel mit Ziegelgittern an der B54](Docs/Karten/b54.png)](Docs/Karten/b54.png) | [![Großes Flugdach mit Zapfsäulen, Tankwagen und Preistafel](Docs/Karten/tankstelle.png)](Docs/Karten/tankstelle.png) |

[![Rückseite des Hofs mit Silos, grauem Holzstadel und Ziegelmauer](Docs/Karten/b54-hof.png)](Docs/Karten/b54-hof.png)

[![Blick über die Straße nach Süden mit Haltestelle, Bach, Brücken und Höfen](Docs/Karten/b54-sued.png)](Docs/Karten/b54-sued.png)

[Kartenbild.cjs](Tools/Kartenbild.cjs) rendert die vier Vorschaubilder. Im Spiel berechnet Unreal Engine Licht und Oberflächen.

| Karte | Was dich erwartet | Startparameter |
| --- | --- | --- |
| B54 Hirnsdorf | Die Ortsdurchfahrt mit Säulenvilla, Stadel, Bushaltestelle, Rüsthaus und Tankstelle. Hinten am Hof stehen Holzstadel und Silos, das runde Silo ist der Ausguck. Gegenüber führen drei Brücken über den Bach zu Obstgarten und Bauernhöfen. Zwei Kanäle laufen unter der Straße durch. | `-ClawMap=b54` |
| Tankstelle Feistritztal | Vom Shop und von der Waschstraße führen Rampen aufs Flugdach. Durch den Tankkeller gelangst du auf die andere Seite der Zapfsäulen. | `-ClawMap=tankstelle` |

### Casa, Hdorf und vier weitere Schauplätze

Öffne mit **F2** die Einrichtung und blättere mit den Pfeilen auf der Kartenvorschau. Für eine Online-Partie brauchen alle dieselbe Spielversion.

| Casa | Hdorf |
| --- | --- |
| [![Casa mit Holzbalkon, Terrasse und Garage](Docs/Karten/casa.png)](Docs/Karten/casa.png) | [![Hdorf mit Traktor, Egge und Anhänger im hinteren Hof](Docs/Karten/hdorf.png)](Docs/Karten/hdorf.png) |
| **Hirnsdorf** | **Graz** |
| [![Schweinehof mit Stall und Traktor](Docs/Karten/hirnsdorf.png)](Docs/Karten/hirnsdorf.png) | [![Murinsel und Grazer Uhrturm](Docs/Karten/graz.png)](Docs/Karten/graz.png) |
| **Schloss** | **Weed Shop** |
| [![Burghof und Wehrgänge](Docs/Karten/schloss.png)](Docs/Karten/schloss.png) | [![Pflanztische und Neonregale](Docs/Karten/weedshop.png)](Docs/Karten/weedshop.png) |

Die Aufnahmen zeigen die Grafikstufe Ultra in Unreal Engine. Ein Klick öffnet das jeweilige Bild.

| Karte | Was dich erwartet | Startparameter |
| --- | --- | --- |
| Casa | Vom Holzbalkon über die Terrasse und durch die Garagenbögen in den Obstgarten. | `-ClawMap=casa` |
| Hdorf | Die rechte Einfahrt führt zu Traktor, Anhänger und Egge im hinteren Hof. Unter dem Solardach geht es zurück. | `-ClawMap=hdorf` |
| Hirnsdorf | Schweinestall, Heuwagen und Traktor. Die Heuböden bieten Deckung über der Futtergasse. | `-ClawMap=hirnsdorf` |
| Graz | Unter dem Uhrturm verbinden zwei Brücken und die tiefer liegende Murinsel die Ufer. | `-ClawMap=graz` |
| Schloss | Vom Mosaikhof führen vier Rampen zu den Wehrgängen über dem Wasser. | `-ClawMap=schloss` |
| Weed Shop | Zwischen den Pflanztischen bleibt ein tiefer Durchgang unter den beleuchteten Regalen. | `-ClawMap=weedshop` |

## Eine neue Version bekommen

Öffne mit **F2** die Einrichtung und klicke rechts neben „Team anpassen“ auf **Updates** oder drücke **U**. Außerhalb des Spiels startest du **Clawtillery-Update.exe** im Spielordner.

| Du hast … | So geht es |
| --- | --- |
| eine Einladung vom Gastgeber | Der Lobby beitreten und bei Bedarf **Version laden** wählen. Das funktioniert ohne GitHub-Konto. |
| eine Windows-ZIP vom Gastgeber | **Clawtillery-Update.exe** im bisherigen Spielordner öffnen und die ZIP auswählen. Dieser Weg funktioniert offline. |
| Internetzugang | Im Updater **Nach Updates suchen** wählen. Das funktioniert ohne Konto. Alternativ die ZIP unter [Releases](https://github.com/demarc7/clawtillery/releases) laden und lokal auswählen. |

Nach der Prüfung schließt du das Spiel und bestätigst die Installation. Das Spiel behält deine Teams und Einstellungen. Hat dein Ordner noch keinen Updater, aktualisiere einmal über die Lobby oder übernimm das Profil wie in der [Anleitung](Tools/Versionen.md) beschrieben.

## Spielen

Die ZIP-Datei vollständig entpacken und `ClawtilleryUE.exe` starten. Der Unterordner `ClawtilleryUE\runtime` muss dabei bleiben. Eine Installation ist nicht nötig. Steuerung und Startparameter stehen in [Spielen.txt](Tools/Spielen.txt).

- **P** öffnet die erste Partie oder setzt die Kampagne fort. **F5** führt nach einem Missionssieg weiter. **L** wählt die Lokalrunde mit Zeche und Standardregeln. **T** wechselt zwischen klassischer Flut und Punktewertung. Voreingestellt ist die Wertung nur in der Schaumschlacht.
- **O** öffnet die Schnelleinstellungen. In der Pause kannst du Maustempo, ruhige Kamera, Untertitel und Lautstärken direkt anpassen. Online läuft die Partie beim Einstellen weiter.
- **F1** öffnet in der Match-Einrichtung den Editor „Team anpassen“ für Namen, Farben, Aussehen, Mausempfindlichkeit und Sprachpaket. Gespeicherte Änderungen im Editor gelten ab dem nächsten Match.
- **F2** öffnet die Match-Einrichtung mit Karte, Regelwerk, Teams, Katzen, Bots und Kisten.
- **F3** öffnet die Kampagne. Alle 32 Missionen sind sofort spielbar.
- **F7** eröffnet in der Match-Einrichtung eine Online-Partie, **F8** tritt einer bei. Die Anleitung steht unter [Online spielen](#online-spielen).
- `Clawtillery.json` neben der EXE enthält Teams, Katzen, Mausempfindlichkeit, Sprachpaket und die Vorauswahl für das nächste Match. Das Spiel legt die Datei beim ersten Start aus der Vorlage an. Alle Felder erklärt [Teams.txt](Tools/Teams.txt).

### Online spielen

| Spielart | Teilnahme | Verbindung |
| --- | --- | --- |
| Lokal | Zwei bis vier Teams abwechselnd an einem Rechner, Bots möglich | Kein Netzwerk nötig |
| Online | Zwei bis vier Menschen an eigenen Windows-Rechnern, ohne Bots | Öffentliche Adresse über Tailscale Funnel |

**Als Host**

1. Die neueste Spielversion verwenden. Tailscale installieren und starten. Das eigene Tailscale-Netz braucht HTTPS und die Berechtigung für Funnel. Andere Freigaben über Serve oder Funnel vorher beenden.
2. Mit F2 die Match-Einrichtung öffnen. Dort Anzahl der Menschen, Karte, Regelwerk, Katzen pro Team und Kisten festlegen.
3. Erst danach F7 drücken und mit Enter bestätigen. Für eine Revanche vor der Bestätigung **R** aktivieren. Dann bleibt der Raum nach dem Match höchstens zwei Minuten für eine erneute Zusage offen. Ohne diese Wahl schließt er wie bisher.
4. Mit F9 den geheimen Einladungscode kopieren und privat an die Gäste schicken.
5. In der Lobby bleiben, während Gäste ihre Version aktualisieren. Sobald alle Plätze besetzt sind, mit Enter starten.

**Als Gast**

1. Die portable Windows-Ausgabe mit Versionsabgleich starten. Ältere Ausgaben benötigen [einmalig die neue ZIP](#auf-eine-neue-version-umsteigen). Tailscale ist für Gäste nicht nötig.
2. Den Einladungscode des Hosts kopieren.
3. Mit F2 die Match-Einrichtung öffnen und F8 drücken.
4. Bietet die Lobby eine neuere Version an, **Version laden** wählen und nach der Prüfung mit **Installieren und schließen** bestätigen. Beide Schritte funktionieren per Mausklick oder mit U. Nach dem Neustart mit derselben Einladung wieder beitreten. Ist die eigene Version neuer, muss der Host sein Spiel aktualisieren.

F10 und danach Enter verlässt die Online-Partie. Esc bricht die Abfrage ab.

**Gut zu wissen**

- Namen und Aussehen stammen vom ersten Team der eigenen `Clawtillery.json`. Die Farbe richtet sich nach dem Platz. Gespeicherte Profile werden nicht überschrieben.
- Bei einem Netzaussetzer versucht das Spiel 45 Sekunden lang, die Verbindung wiederherzustellen. In der Lobby ist der Platz 15 Sekunden reserviert. Danach kann ihn ein anderer Gast übernehmen. In einer laufenden Partie warten alle bis zu 45 Sekunden auf den Gast. Bei endgültigem Ausfall endet die Partie. Ein vorab für die Revanche offener Raum kann anschließend mit zwei oder drei Anwesenden neu besetzt werden. Nach einem Platzwechsel erneut zustimmen. Das Spiel muss dafür durchgehend laufen.
- Gemeinsame Partien mit der Browserversion und ein Wechsel des Hosts sind nicht möglich.

**Sicherheit für den Host**

- Während des Hostens ist das Spiel über Tailscale Funnel auf Port 8443 öffentlich erreichbar. Die verschlüsselte Verbindung führt ausschließlich zum lokalen Spiel. Am Router ist keine Einstellung nötig.
- Die Tailscale-Sperre Shields Up ist in dieser Zeit ausgeschaltet. Andere Geräte im Tailscale-Netz können den Rechner erreichen, soweit die Netzregeln es erlauben.
- Am Ende schaltet das Spiel Shields Up ein. Nach einem Absturz versucht ein Hilfsprozess, die Freigabe zu schließen und Shields Up wieder einzuschalten. Prüfe danach in Tailscale, ob Shields Up aktiv und die Freigabe auf 8443 beendet ist.
- Nach einem Stromausfall versucht das Spiel beim nächsten Start, Shields Up wieder einzuschalten. Danach in Tailscale prüfen, ob Shields Up eingeschaltet ist.

### Auf eine neue Version umsteigen

**Erster Umstieg oder manuelles Update.** Alle Instanzen schließen. Die ZIP aus vertrauenswürdiger Quelle in einen neuen Ordner entpacken. Vor dem ersten Start die eigene `Clawtillery.json` aus dem bisherigen Spielordner neben die neue `ClawtilleryUE.exe` kopieren. So bleiben Teams, Katzen, Stimmen und Einstellungen erhalten.

**Spätere Updates als Gast.** Der [Versionsabgleich in der Lobby](Tools/Versionen.md) lädt fehlende Datenblöcke, prüft das signierte Dateiverzeichnis und übernimmt das lokale Profil nach dem Schließen des Spiels. Die alte Ausgabe bleibt unter `Clawtillery-Vorher-…` neben dem Spielordner. Der übergeordnete Ordner muss beschreibbar sein und Platz für eine vollständige weitere Kopie plus 160 MiB Reserve bieten.

## Projekt bauen

Für eine verteilbare Version wird der lokale Windows-Signaturschlüssel des Buildkontos benötigt. Details zur [Veröffentlichung und Schlüsselverwaltung](Tools/Versionen.md#veröffentlichung) vor dem Paketlauf lesen. Spieler brauchen lediglich die entpackte ZIP.

Das Originalspiel bleibt separat. Der für die Unreal-Version benötigte Spielcode ist im Verzeichnis `runtime` enthalten. Für ein kurzes Arbeitsverzeichnis eignet sich beispielsweise `C:\Games\ClawtilleryUE`. Eine Installation von Node.js oder npm ist nicht nötig.

1. Über den [Epic Games Launcher](https://dev.epicgames.com/documentation/en-us/unreal-engine/install-unreal-engine) Unreal Engine 5.7 oder neuer für Windows installieren. Der aktuelle Stand ist mit 5.7.4 gebaut. Das Skript verwendet die neueste gefundene Version. Für einen abweichenden Installationsort kann der Pfad mit `-EngineRoot` angegeben werden.
2. Die [Microsoft-C++-Buildwerkzeuge für UE](https://dev.epicgames.com/documentation/en-us/unreal-engine/setting-up-visual-studio-development-environment-for-cplusplus-projects-in-unreal-engine) mit MSVC 14.44 für x64, dem Windows SDK 10.0.26100.0 und dem .NET Framework SDK 4.8 installieren.
3. Nach dem Klonen im Projektordner einmal `.\Tools\Get-Node.ps1` in PowerShell ausführen. Das Skript bezieht die vorgesehene Node-Laufzeit mit Lizenz und prüft Prüfsumme und Herausgeber. Danach `Build-Windows.cmd` ausführen. Für einen reinen Systemcheck in PowerShell `.\Tools\Package-Windows.ps1 -CheckOnly` verwenden. Der Build führt zuerst die Tests aus, erstellt das Editor-Modul, erzeugt Texturen und Materialien in `Content/Claw` und baut die Shipping-Ausgabe. Der Import prüft die Eingaben in `Tools/Surfaces` und erzeugt bei Bedarf die zugehörigen Texturen und Materialien. Mit `-ImportSurfaces` lässt sich der Import erzwingen.
4. Zum Bearbeiten das Projekt nach der Materialerzeugung mit dem Editor öffnen. Für die Spieler ist nur das entpackte Ergebnis unter `Dist/<Zeitstempel>/Clawtillery-Win64.zip` vorgesehen. Die ZIP-Datei wird erst geschrieben, wenn die gepackte EXE zwei Startprüfungen besteht. Die erste verlangt 16 Katzen, zwei Sekunden Simulation und ein sichtbares 3D-Bild. Die zweite startet mit der mitgelieferten Profilvorlage. Danach den Spielordner auf einem zweiten Windows-Rechner ohne Entwicklerwerkzeuge prüfen.

Beispiel für einen eigenen Engine-Pfad

```powershell
.\Tools\Package-Windows.ps1 -EngineRoot 'D:\Epic Games\UE_5.7'
```

## Umfang

- Zwei bis vier lokale Teams mit je einer bis vier Katzen. Voreingestellt sind vier Teams zu vier Katzen. Die KI kann einzelne oder alle Teams übernehmen. Karte, Regelwerk und Teamgröße lassen sich mit F2 wählen. Befehlszeilenparameter stehen in [Spielen.txt](Tools/Spielen.txt).
- Online spielen zwei bis vier Menschen mit je einem Team. Bots sind dabei ausgeschaltet.
- Die Kampagne unter F3 enthält alle 32 Missionen. Das Spiel speichert die zuletzt gewählte Mission, den Einstieg zum Weiterspielen und die gewonnenen Missionen im Abschnitt `campaign` von `Clawtillery.json`. Mit **P** setzt du nach einem Neustart die Kampagne fort. Nach einem Sieg führt **F5** zur nächsten Mission. Für den Umzug auf einen anderen Rechner nimm die Profildatei mit. Zwischensequenzen fehlen noch.
- Der Quellstand umfasst 57 Arsenalplätze einschließlich Auslassen, 21 Karten und 32 Missionen. Die Kernmodule stammen aus der Webversion. [Sync-Core.cjs](Tools/Sync-Core.cjs) ergänzt die Unreal-Anpassungen, darunter die [sechs regionalen Spielfelder](Tools/Region.js), die [zwei Karten aus Hirnsdorf](Tools/Country.js), [Kulissen](Tools/RegionArt.js) und [vereinfachten Low-Modelle](Tools/LowSet72.js).
- Opus 5.6 mit xhigh hat den Eingabeadapter, die Vergleichstests sowie die erste Fassung des HUDs und des Waffenmenüs geliefert. Integration und Korrekturen sind in diesem Projekt enthalten.
- Das UE-Modul verwaltet Eingaben, Kamera, HUD, Licht, Nebel, Wasser, Partikel und prozedurale Geometrie. Die Darstellung nutzt DX12 mit Shader Model 6, TSR, Lumen und virtuelle Schattenkarten. Für die Oberflächen gibt es 56 PNG-Quellbilder, darunter 21 kartenspezifische Bodenmuster und eigene Reliefbilder für die Grundmaterialien. Der Startparameter `-ClawLow` reduziert Auflösung und Beleuchtungsaufwand.
- Die Originalregeln laufen mit 60 festen Schritten pro Spielsekunde im mitgelieferten signierten Node-Prozess für Windows x64. Er kommuniziert über zwei lokale Pipes. Der Editor hostet keine Webseite. Die Spielversion braucht keinen Browser. Lokale Partien kommen ohne offene Ports aus. Beim Hosten einer Online-Partie leitet Tailscale Funnel den öffentlichen Port 8443 per WSS an das lokale Spiel weiter. Der Unterordner `runtime` muss neben dem Ordner `Binaries` im Projekt bleiben. Die Node-Lizenz befindet sich in `runtime/node/LICENSE`. Die Online-Verbindung nutzt die Bibliothek `ws` unter MIT-Lizenz.
- F1 öffnet die Auswahl für 36 Sprachpakete, 24 feste Sprechrollen, Mischung und Kneipenmodus. Musik und Effekte sind separat steuerbar. Die Kürzel stehen in [Teams.txt](Tools/Teams.txt).
- Die Originalshader, aufwendige Gesichtsverformungen und die Lippensynchronisation sind noch nicht vollständig in Unreal übertragen. Ein vollständiger Eingabe- und Mehrspielertest steht noch aus.

## Hardware

| Start | Grafik |
| --- | --- |
| `ClawtilleryUE.exe` | Automatische Auswahl beim ersten Start. F1, nochmals F1 und die Grafikstufe wählen. Die Wahl greift nach dem Neustart. Mittel (`-ClawMedium`) zeigt dieselbe Szene wie Ultra mit einfacherer Beleuchtung. Bei 4K rendert Mittel die Spielwelt intern mit bis zu 1920 × 1080 Pixeln, Ultra mit bis zu 94 % pro Achse. Bei hoher GPU-Last kann das Spiel die interne Auflösung vorübergehend senken. Schrift und HUD bleiben nativ. |
| `Clawtillery-Nativ.cmd` | Ultra mit 100 % interner Auflösung auch in 4K. Gleiche Wirkung wie `-ClawNative`. |
| `Clawtillery-Low.cmd` | 1080p im Fenster, bis zu 80 % interne Auflösung, einfachere Schatten und kein Lumen. |

Die drei Starts verwenden dasselbe Profil. Für Messungen auf dem Zielgerät gibt es [Test-Grafik.ps1](Tools/Test-Grafik.ps1).

Bei mehreren Spielinstanzen am selben PC begrenzt das Spiel zusätzliche Fenster im Hintergrund auf höchstens 60 FPS. Das erste Spiel und das aktive Fenster behalten ihre Bildrate. Mit `-ClawUncapped` lässt sich diese Begrenzung für das jeweilige Fenster ausschalten.

Frühere automatisierte LAN-Partien in 4K liefen auf einer RTX 4090, einer RTX 5090 und einer RX 6800. Für die vier neuen Karten liegen lokale Unreal-Bildprüfungen auf der RTX 4090 vor. Eine RX 6600 XT wurde noch nicht vermessen. Die automatisierten Partien ersetzen weder eine vollständige Prüfung der Bedienung noch einen Internet-Spieltest mit menschlichen Spielern.

## Prüfungen

Zum Umfang der Testfassung siehe [Neu.txt](Tools/Neu.txt). Die [Prüfliste zur Veröffentlichung](Tools/Freigabe77.md) dokumentiert Inhalte und offene Nachweise. Für eine schnelle Rückmeldung im entpackten Spiel erzeugt `Fehlerbericht.cmd` ein lokales Textformular. Es wird nichts hochgeladen.

Die optionale Revancheprüfung läuft mit `.\runtime\node\node.exe Tools\Serie77.cjs` auf Loopback mit Standardregeln. Für unabhängige Räume stehen `--quick` und `--crates` zur Verfügung. `--all` nimmt alle 21 Karten in die Serie auf. `--region` spielt Hirnsdorf, Graz, Schloss, Weed Shop, Casa, Hdorf, B54 Hirnsdorf und Tankstelle Feistritztal nacheinander im selben Raum. `--courtyards` wählt Casa und Hdorf. Mit `--gaps` simuliert sie stattdessen einen Ausfall eines Gasts für 10, 40 und 55 Sekunden. Die Messung `Tools\Test-Grafik.ps1` unterstützt `-MitTon` und `-DreiExplosionen`. Bildzeiten ab Eingabefreigabe separat von den ersten Ladebildern auswerten.

`.\Tools\Package-Windows.ps1 -TestsOnly` führt in PowerShell die Tests für Match, Szenenübertragung, Stimmen und Kampagne aus. Unreal ist dafür nicht nötig. Der Kampagnentest umfasst alle 32 Missionen. Der Test der Schussfolge startet die echte Windows-Laufzeit mit umgeleiteter Standardein- und -ausgabe. Der Kartentest kontrolliert die Kamerawerte, Geometrie und Positionsdaten mit einer virtuellen Fenstergröße von 3840 × 2160. Hierbei entstehen keine gerenderten Bilder.

```powershell
.\runtime\node\node.exe --no-addons Tools\Soak.cjs tavern pirates abbey
.\runtime\node\node.exe Tools\Sync-Core.cjs ..\clawtillery --check
```

Der zweite Befehl vergleicht die Dateien mit dem danebenliegenden Originalspiel und prüft die für Unreal vorgesehenen Abweichungen. Bei einem Fehler vor dem Paketbau zuerst die Quelle und die entsprechende Patchdatei prüfen.

Beim Abgleich mit der Webversion behält [NativeCore.cjs](Tools/NativeCore.cjs) die Geometrie, die Kameraprojektion und die Felldaten. Unreal übernimmt das Zeichnen und die Berechnung der Küstenlinie. Die WebGL-Shader und das JPEG-Archiv für den Browser entfallen. Der Windows-Build verwendet Lumen ohne den Offline-Path-Tracer und packt die Dateien mit verlustfreier ZIP-Kompression. Das Build-Log nennt die ZIP-Größe in Byte.

Für ungerenderte Dauerläufe gibt es den gesonderten Modus `-ClawProbe -ClawFullMatch -ClawHeadlessMatch -ClawAllowFinish -ClawReviewStats -unattended -nullrhi -NoSound`. Er prüft die Partie ohne Bildschirmaufnahme und liefert keine gültigen Grafikwerte. `Package-Windows.ps1 -ProbeAdapter 1` wählt ausschließlich für die Grafikprüfungen beim Paketbau den DXGI-Adapter mit Index 1. Diese Wahl wird nicht gespeichert.

Für ein Prüfbild startet das Spiel mit `-ClawProbe -ClawPixels -ClawSaveFrame`. Zusätzlich zeigt `-ClawReview=setup` die Match-Einrichtung, `-ClawReview=hud` die Anzeige im Match, `-ClawReview=arsenal` die Waffen und `-ClawReview=book` die Missionsauswahl. Mit `-ClawMission=2` öffnet die Auswahl die zweite Mission und die Startprüfung erwartet deren Teamgröße. Das Bild heißt `ClawProbe.png` und liegt im Saved-Verzeichnis des Spiels. Der Rückgabewert 42 steht für eine bestandene Prüfung.

| Karte | Simulationsschritte | Ausgelöste Waffen | Sieger |
| --- | ---: | ---: | --- |
| Hafenkneipe | 68 208 | 106 | Team 4 |
| Pfotenbucht | 53 608 | 83 | Team 3 |
| Katzendrale | 106 776 | 155 | Team 1 |

Die drei Partien wurden beschleunigt mit vier KI-Teams, vier Katzen pro Team, mittlerer Schwierigkeit und Seed 476 bis zum Ende simuliert. Die Zählung verwendet die fire-Ereignisse des Originalspiels.
