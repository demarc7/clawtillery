# Clawtillery für Windows · Changelog

**Deutsch** · [English](CHANGELOG.en.md) · [Clawtillery](README.md)

Hier findest du die Änderungen jeder veröffentlichten Windows-Version, die neueste zuerst. Ein Klick auf die Versionsnummer öffnet den Download und die vollständigen Hinweise zum jeweiligen Build.

Aktualisieren kannst du das Spiel über **F2 → Updates → Nach Updates suchen**. Für eine gemeinsame Online-Partie sollten alle dieselbe vollständige Versionsnummer haben. [Hilfe zum Versionswechsel und zur Profilübernahme](Tools/Versionen.md)

## 1. Januar 2027

### [v0.1.0-20270101-161820](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20270101-161820) · Kamera, Tankstelle und drei neue Spielvarianten

- **Kamera und Tankstelle.** Große Blickwechsel beim Zugwechsel, Kistenabwurf und im Flug blenden kurz über. Beim Zielen bleibt die Steuerung direkt. An der Tankstelle fallen ungünstige Startplätze an Rampenkanten weg. Die Kamera sucht auf engen Karten eine freie Richtung. Bei ruhiger Kamera verfolgst du Kistenabwürfe auf der Karte.
- **Schießstand, Wochenwurf und Hofmeisterschaft.** Auf der Startseite öffnet **G** den Schießstand. Mit **F5** kannst du denselben Schuss bei gleichem Wind und Gelände wiederholen. **J** startet die Wochenaufgabe. Mit **H** spielt ihr an einem PC um den Pokal. Wer zuerst zwei Partien gewinnt, holt ihn.
- **Fauch-Jet und Zoom.** Der Jet hat jetzt 15 statt 9 Sekunden Schub. Beim Gleiten sparst du Treibstoff. Mit dem Mausrad kannst du bis zum sechsfachen Kameraabstand herauszoomen. Auch Zuschauer können ihre Ansicht unabhängig einstellen.
- **Kampagne und Arsenal.** Mission 1 beginnt mit einem sichtbaren Gegner und einer Kraftmarke. Mission 2 zählt Schaden mit der Wollrakete. Ein Klick nach dem Scrollen übernimmt die Auswahl im Arsenal. Kleinere Namensschilder lassen am Bildrand mehr Platz.
- **Online und Wiederholungen.** Die Lobby erklärt, wie lange ein Platz reserviert bleibt und wie du zurückkehrst. Eine ausgeschaltete Killcam gibt ihren Speicher frei. Beim Beenden wartet das Spiel kurz auf laufende Speichervorgänge.

## 31. Dezember 2026

### [v0.1.0-20261231-111251](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261231-111251) · Killcam, größere Karten und Rückstoß

- **Bewegung und Zielen.** Katzen laufen langsamer. Drücke die Leertaste zweimal innerhalb von 0,4 Sekunden für einen hohen Rückwärtssalto. Umschalt beruhigt das Visier. Die MP zieht nach oben und zur Seite. MP und Krallenschrot verlieren auf Distanz an Kraft.
- **Kampf.** In einem normalen Zug kannst du ein Hilfsmittel und danach eine Waffe einsetzen. Die Königskralle schlägt viermal zu. Hilfskisten bringen manchmal doppelten und selten dreifachen Schaden für diesen Zug. Bots berücksichtigen den Bonus.
- **Karten.** Acht Karten bieten mehr Bewegungsfreiheit. B54 und Tankstelle haben neue Details. Der Tsunami erreicht jetzt auch auf hoch gelegenen Karten die tieferen Bereiche. Vorsicht, er erfasst auch dein Team. Mit 16 Katzen dauert der Start einer Partie auf B54 und an der Tankstelle etwas länger als in der Vorversion.
- **Kisten und Treffer.** Der Kistenabwurf läuft vor dem Zugtimer. Mit der Leertaste überspringst du ihn. Die Reliefkarte hebt neue Kisten hervor. Nur das Team, das eine Kiste einsammelt, liest den Inhalt. Der Trefferbericht erfasst Soforttreffer und zählt den Schaden auch während anderer Hinweise weiter.
- **Lokale Wiederholungen.** Besonders starke Treffer siehst du noch einmal in Zeitlupe. Mit **S** speicherst du die Szene, mit der **Leertaste** überspringst du sie. Öffne mit **Tab** das Arsenal. **R** zeigt gespeicherte Szenen, **X** schaltet die Killcam um. Online bleibt das bisherige Tempo ohne Killcam erhalten. ([#174](https://github.com/demarc7/clawtillery/pull/174))

### [v0.1.0-20261231-013109](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261231-013109) · Ruhigere Kamera und neue Startwaffen

- In der **Artillerie** startet jedes Team zusätzlich mit einer Winkekatze und einem Wellness-Schinken. Die **Hinterhofprügelei** bekommt Urschnurren und Platztausch. Kisten können diese Waffen nachliefern. Die Vorräte der Kampagne bleiben gleich. ([#167](https://github.com/demarc7/clawtillery/pull/167))
- Die Kamera schwenkt bei einer Kehrtwende um den Bot und wechselt an Mauern und Türstürzen seltener abrupt die Richtung. Lässt du **Q** unter einem niedrigen Dach los, kehrt sie hinter die Katze zurück. Die **ruhige Kamera** schneidet nach entfernten Einschlägen direkt zurück. ([#168](https://github.com/demarc7/clawtillery/pull/168), [#172](https://github.com/demarc7/clawtillery/pull/172), [#173](https://github.com/demarc7/clawtillery/pull/173))
- Bei der **Mitternachtsmaske** verdecken Zäune und Dächer die Zielmarkierung seltener. Das gilt auch beim letzten Hieb. ([#170](https://github.com/demarc7/clawtillery/pull/170))
- Beim Sprung unter einem Sims kann die Katze einen Schritt zurücktreten, wenn dahinter Platz ist. ([#169](https://github.com/demarc7/clawtillery/pull/169))
- Zielst du mit dem **Kratztunnel** über freiem Boden zu hoch, bekommst du einen Hinweis und kannst ohne Verlust von Vorrat und Zug neu zielen. Das Spiel prüft auch flache Winkel und Wände außer Reichweite. ([#171](https://github.com/demarc7/clawtillery/pull/171))

## 30. Dezember 2026

### [v0.1.0-20261230-212803](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-212803) · Kleinerer Windows-Download und freie Sicht

- Das Windows-ZIP ist von 928,2 MB auf **667,9 MB** geschrumpft. Das spart 28 % beim Download. Alle 21 Karten, Sprachpakete, Musikstücke und Grafikstufen bleiben erhalten. Der Build lässt den alten WebGL-Renderer und die Modelle für den Offline-Path-Tracer weg und komprimiert die Dateien stärker und verlustfrei.
- Bei **Urschnurren** vor einer Wand siehst du die Katze und den Tunneleingang. Die Kamera der **Mitternachtsmaske** zeigt die Markierung auch vor Wänden und unter niedrigen Dächern. ([#163](https://github.com/demarc7/clawtillery/pull/163))
- Auf **Casa, Hdorf, B54 und an der Tankstelle** weicht die Kamera nahen Brettern aus. Zäune, Tore und Dachrinnen geben die Sicht auf die aktive Katze frei. Feste Deckung hält weiterhin Schüsse ab. Die Kamera prüft auch den Rückweg auf Hindernisse. ([#164](https://github.com/demarc7/clawtillery/pull/164), [#165](https://github.com/demarc7/clawtillery/pull/165))
- Auf der B54 und an der Tankstelle halten Fensterläden Abstand zum Türrahmen. ([#166](https://github.com/demarc7/clawtillery/pull/166))

### [v0.1.0-20261230-183247](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-183247) · Kistenwahn, sieben Waffen und die erweiterte B54

- **Kistenwahn** steht unter **F2 → Regelwerk** zur Auswahl. Du startest mit Wollrakete und Pfotenhieb. Bei automatischem Nachschub liegen zwei Waffenkisten bereit. Nach jedem Zug fallen bis zu zwei weitere. Der Gastgeber kann die seltenen Glückskatzen-Kisten ausschalten. ([#158](https://github.com/demarc7/clawtillery/pull/158))
- **Sieben neue Waffen** bringen das Arsenal auf 57 Einträge einschließlich Auslassen. Schnurr-UFO, Discokugel, Winkekatze, Platztausch, Urschnurren, Wellness-Schinken und Mitternachtsmaske kannst du in **Totales Chaos** ab der ersten Runde ausprobieren. ([#156](https://github.com/demarc7/clawtillery/pull/156))
- **B54 Hirnsdorf** hat eine neue Südseite. Über drei Brücken erreichst du die Höfe und den Obstgarten. Am Bach entlang führt ein Weg zu den Durchlässen unter der Straße. ([#152](https://github.com/demarc7/clawtillery/pull/152))
- Die Kamera steigt beim ersten Anflug über Häuser und fliegt bei niedrigen Decken flacher. Bei der Winkekatze bleibt sie für alle drei Stampfer über dem Krater. Auf Casa, Hdorf, B54, an der Tankstelle und im Garten bleiben Asphalt, Putz und Baumstämme frei von Grasstruktur. ([#157](https://github.com/demarc7/clawtillery/pull/157), [#153](https://github.com/demarc7/clawtillery/pull/153))
- **Bots** behalten an einer Mauer die Laufrichtung bei oder brechen den Weg ab. Im Kistenwahn laufen sie im selben Zug kein zweites Mal zu einer Kiste, die sie nicht erreicht haben. Das gilt auch beim Rückzug nach dem Schuss. ([#160](https://github.com/demarc7/clawtillery/pull/160))
- Die **Katzenminzwolke** bildet weichen Nebel. Blätter werden vor der Kamera kleiner und die Ränder großer Wirkungsbereiche sind schmaler. ([#161](https://github.com/demarc7/clawtillery/pull/161))
- Auf **Mittel und Ultra** tragen die Bäume auf B54, an der Tankstelle, auf Casa und in Hirnsdorf mehr Laub und Zweige. Ein Treffer, der die Krone zerstört, reißt das Laub mit. ([#162](https://github.com/demarc7/clawtillery/pull/162))
- Auf **Ultra** verwendet Lumen für Spiegelungen Distanzfelder. Die Beleuchtung per Hardware-Raytracing bleibt aktiv. Das soll Abstürze beim gleichzeitigen Laden mehrerer Partien auf der RX 6800 verhindern. ([#159](https://github.com/demarc7/clawtillery/pull/159))
- Wer auf Englisch spielt, sieht beim Beitritt auch die Updatehinweise auf Englisch. Die Sitzplatzmeldung verwendet den Namen aus der Teamliste. Eigene Teamnamen bleiben erhalten. ([#154](https://github.com/demarc7/clawtillery/pull/154), [#155](https://github.com/demarc7/clawtillery/pull/155))

### [v0.1.0-20261230-144722](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-144722) · B54 Hirnsdorf und Tankstelle Feistritztal

- **B54 Hirnsdorf** und **Tankstelle Feistritztal** erweitern die Auswahl unter **F2** auf 21 Karten. ([#151](https://github.com/demarc7/clawtillery/pull/151))
- Auf der **B54** hast du vom runden Silo hinter dem Hof aus den Überblick. Durch zwei Kanäle unter der Straße gelangst du auf die andere Seite des Ortes.
- An der **Tankstelle** führen zwei Rampen vom Shop und von der Waschstraße aufs Flugdach. Beide Übergänge sind ohne Sprung begehbar. Im Tankkeller kannst du unter den Zapfsäulen die Seite wechseln.

### [v0.1.0-20261230-130739](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-130739) · Casa, Hdorf und fairere Startplätze

- **Casa und Hdorf.** Über **F2** stehen jetzt 19 Karten zur Wahl. In Casa geht es vom Holzbalkon über die Terrasse und durch die Garagenbögen in den Obstgarten. In Hdorf führt die rechte Einfahrt zum großen Hof mit Traktor, Egge, Anhänger und Strohballen. Durch den Querbau unter dem Solardach geht es zurück in den Innenhof.
- **Deutsch und Englisch.** Mit **O** und anschließend **L** wechselst du auch mitten im Match die Sprache. Menüs, HUD, Waffenhilfen, Kampagne, Lobby und Updater folgen deiner Wahl. Für Katzenstimmen und ihre Untertitel gilt das Sprachpaket des Teams. Die Anleitungen liegen jetzt in beiden Sprachen in der ZIP.
- **Startplätze.** Im klassischen Spiel mit mehreren Katzen pro Team verteilt das Spiel die vorhandenen Plätze nach Höhe, Gegnerabstand und Randlage ausgewogener auf die Teams. Missionen und Einzelduelle behalten ihre Aufstellung. ([#149](https://github.com/demarc7/clawtillery/pull/149))
- **Kamera und Mimik.** Das Mausrad zoomt in der Kartenansicht weich. Getroffene Katzen kneifen die Augen zusammen. ([#148](https://github.com/demarc7/clawtillery/pull/148), [#150](https://github.com/demarc7/clawtillery/pull/150))

### [v0.1.0-20261230-105946](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-105946) · Deutsch und Englisch für Menüs und HUD

- **Menüsprache.** Öffne mit **O** die Einstellungen und klicke oben rechts auf **English** oder drücke **L**. Derselbe Knopf bringt dich zurück zu Deutsch. Der Wechsel funktioniert auch im Match. Die Auswahl bleibt in `Clawtillery.json` unter `uiLanguage` gespeichert. Ältere Profile starten auf Deutsch.
- **Spieltexte.** Die englische Oberfläche umfasst den Spielaufbau, den Team-Editor, das HUD, alle 50 Waffen mit Hilfetexten, die 32 Kampagnenmissionen, die Lobby und den Windows-Updater. Der Updater liest die Sprache beim Öffnen.
- **Mehrspieler.** Jeder kann die Sprache unabhängig wählen. Eigene Team- und Katzennamen, Sprachpakete und die dazugehörigen Untertitel bleiben erhalten. Die Stimmen kannst du separat unter **F1** anpassen.

### [v0.1.0-20261230-095803](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-095803) · Ruhigere Kamerafahrten, neue Grafikstufe und mehr Kartendetails

- **Kamera.** Die Kamera beschleunigt beim Wechsel zur nächsten Katze sanft. Bei schnellen Schwenks kann Unreal die vorherigen Bilder für die Kantenglättung weiterverwenden. Bei weit entfernten Treffern fliegt die Kamera auch dann ruhig weiter, wenn eine Mauer kurz die Sicht versperrt. Bei einer Flutwelle berücksichtigt sie Höhenunterschiede früher. ([#138](https://github.com/demarc7/clawtillery/pull/138), [#139](https://github.com/demarc7/clawtillery/pull/139), [#145](https://github.com/demarc7/clawtillery/pull/145), [#147](https://github.com/demarc7/clawtillery/pull/147))
- **Grafikstufen.** Unter **F1 → F1** findest du jetzt **Low, Mittel und Ultra**. „Mittel“ behält die Details der Szene bei und vereinfacht Beleuchtung, Schatten und Spiegelungen. „Flüssig“ heißt jetzt „Low“. Deine bisherige Wahl bleibt erhalten. Bei anhaltend hoher GPU-Last kann das Spiel die interne Auflösung vorübergehend senken, auch unter DirectX 12 mit Unreal 5.7. Schrift und HUD bleiben scharf. Mit **Clawtillery-Nativ.cmd** bleibt die Auflösung bei 100 Prozent. ([#140](https://github.com/demarc7/clawtillery/pull/140))
- **Teamfarben.** Wenn ein Feld oder ein anderer Name im Weg ist, kann das Namensschild zur Seite oder unter die Katze ausweichen. ([#141](https://github.com/demarc7/clawtillery/pull/141))
- **Karten.** In Hirnsdorf wachsen Gräser und Blumen auf den Wiesen. Die Murinsel in Graz hat Stahlplatten, das Schloss Stoffpolster und der Weed Shop Holzböden. Auf Mittel und Ultra haben die Bäume im Hintergrund mehr Äste und Blätter. Im Markt sind Regale und Fliesen besser unterscheidbar. Die Lounge hat Holztische und die Hafenkneipe ein mattes Tischtuch. ([#142](https://github.com/demarc7/clawtillery/pull/142), [#143](https://github.com/demarc7/clawtillery/pull/143), [#144](https://github.com/demarc7/clawtillery/pull/144))
- **Online.** Wenn der Host den Raum schließt, haben Gäste bis zu acht Sekunden Zeit, die Abschiedsmeldung zu empfangen. Das verhindert unnötige Verbindungsversuche nach einem kurzen Hänger. Bei einem sofortigen Programmabbruch kann die Meldung weiterhin ausbleiben. ([#146](https://github.com/demarc7/clawtillery/pull/146))

### [v0.1.0-20261230-003451](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-003451) · Direktere Maussteuerung, ruhigere Kamera und neues Licht

- **Maus und Kamera.** Mit **O** kannst du die Empfindlichkeit von **0,20 bis 6,00** einstellen. **X** setzt sie auf 1,00 zurück. Beim Umsehen folgt die Kamera der Maus direkt. Schwenks per Taste bleiben sanft. ([#125](https://github.com/demarc7/clawtillery/pull/125), [#128](https://github.com/demarc7/clawtillery/pull/128))
- **Zugwechsel und Treffer.** Beim Flug zur nächsten Katze weicht die Kamera Hindernissen früher aus. Bei Minznebel und Riesenpfote sucht sie einen Blickwinkel, der die getroffenen Katzen neben Säulen und Vorsprüngen besser zeigt. Nach einem Nahbereichstreffer startet die Rückfahrt zum Schützen beim zuletzt sichtbaren Bild. Direkt vor einer Mauer steigt die Kamera dabei schrittweise an. ([#137](https://github.com/demarc7/clawtillery/pull/137), [#126](https://github.com/demarc7/clawtillery/pull/126), [#136](https://github.com/demarc7/clawtillery/pull/136))
- **Teams.** Namen in Teamfarbe, Zeichen neben dem Namen und Halstücher kennzeichnen die Teams. Dunkle Namen werden für bessere Lesbarkeit aufgehellt. Die leuchtenden Umrisse und Bodenkreise entfallen. Auf der Übersichtskarte markiert ein Ring die aktive Katze. ([#127](https://github.com/demarc7/clawtillery/pull/127))
- **Bildaufbau.** Die Engine bekommt Kamerasprünge gemeldet, damit sie verdeckte Figuren nach einem Schnitt neu prüft. Sie berechnet weniger Bilder im Voraus. Gras und kleine Objekte behalten ihre Zuordnung, und kurz ausgeblendete Modelle können wiederverwendet werden. Ändert sich ein Modell genau beim Ausblenden, verwirft das Spiel die alte Form. ([#129](https://github.com/demarc7/clawtillery/pull/129), [#131](https://github.com/demarc7/clawtillery/pull/131), [#132](https://github.com/demarc7/clawtillery/pull/132), [#133](https://github.com/demarc7/clawtillery/pull/133))
- **Licht, Gras und Wasser.** Auf Ultra erhalten Schatten mehr Farbe und Grashalme Licht von beiden Seiten. Der Rasen ist dichter. Der Hafen hat petrolfarbenes, der Gartenteich grünliches Wasser. Die detailliertere Beleuchtung kann auf Ultra mehr GPU-Leistung kosten. ([#134](https://github.com/demarc7/clawtillery/pull/134), [#135](https://github.com/demarc7/clawtillery/pull/135))
- **Tests.** Der Paketcheck prüft nun alle Änderungslisten des Spielkerns. Die Tests für den Mausregler decken alle 59 Positionen ab. ([#130](https://github.com/demarc7/clawtillery/pull/130), [#125](https://github.com/demarc7/clawtillery/pull/125))

## 29. Dezember 2026

### [v0.1.0-20261229-213814](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261229-213814) · Vier neue Karten, ruhigere Geschosskamera und feinere Felldetails

- Im freien Spiel und in der Online-Lobby gibt es jetzt **17 Karten**. Neu sind **Hirnsdorf** mit Schweinestall, Heuböden und Traktor, **Graz** mit Uhrturm und Murinsel, **Schloss** mit Zugbrücken und Wehrgängen sowie **Weed Shop** mit Pflanztischen und Neonregalen. Alle vier haben eigene Bodenmuster, Menübilder und vereinfachte Kulissen für Low.
- Bleibt ein Geschoss in einer Ecke oder unter einem Vorsprung liegen, hält die Kamera die freie Sichtposition. Das reduziert das Hin und Her bis zur Explosion. [#121](https://github.com/demarc7/clawtillery/pull/121)
- Auf Ultra sträubt sich das Rückenfell erschrockener oder getroffener Katzen in feinen Büscheln. Low behält die einfachere Darstellung. [#122](https://github.com/demarc7/clawtillery/pull/122)
- In den Küchenmissionen passt der Blick aus dem Fenster zur Tageszeit. In „Abgelaufen“ leuchten nachts die Fenster im Dorf, in „In der Speis“ geht die Sonne unter. [#123](https://github.com/demarc7/clawtillery/pull/123)
- Nach einem Kameraschnitt sollen zuvor verdeckte Katzen sofort sichtbar sein. Dafür ist die zeitversetzte Verdeckungsabfrage der Engine ausgeschaltet. Je nach Szene kann das etwas mehr Grafikleistung kosten. [#124](https://github.com/demarc7/clawtillery/pull/124)

### [v0.1.0-20261229-185907](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261229-185907) · Flüssigere Bewegungen, neue Böden und Wetterspuren

- Bei der Landung, beim Wurf und beim Waffenwechsel schwingen Pfoten, Beine und Schwanz in die nächste Haltung. Die Katze folgt dem Fadenkreuz beim Zielen weiterhin direkt.
- Streift eine Rakete eine Wand oder ein Dach, hält die Kamera möglichst Abstand und sucht bei verdeckter Sicht einen freien Blickwinkel.
- Gartenerde, Schiffsplanken und die Steinplatten der Abtei haben eigene Oberflächen. Auf den Planken wächst kein Gras mehr. Im Winterdorf ersetzt feiner Pulverschnee das sich wiederholende Ringmuster.
- Regen hinterlässt nasse Böden und Pfützen, Schnee bleibt auch außerhalb des Winterdorfs liegen. Auf High und Ultra werden Katzen im Freien nass. Nach Explosionen bleibt kurz Ruß im Fell.
- Beim Austausch zerstörter Geländestücke verwendet das Spiel eine andere Einstellung für Raytracing. Sie soll einem seltenen Absturz vorbeugen.
- **Bekanntes Problem** Auf einem Testrechner mit RTX 4090 trat bei 4K Ultra im Garten ein GPU-Fehler auf. Die Ursache ist offen. `Clawtillery-Low.cmd` startet das Spiel im 1080p-Fenster.

### [v0.1.0-20261229-122128](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261229-122128) · Ruhigere Kamerafahrten und saubere Kraterränder

- Die Kamera kann an Flaschen, Fässern und Pflanzen vorbeischwenken, ohne dass sie sofort wieder ins Bild blitzen. Bei einem Kameraschnitt und auf der Übersichtskarte endet die kurze Ausblendung.
- Die Ultra-Version lädt große Kulissen bereits beim Kartenstart. Beim Anflug auf die erste Katze muss das Spiel dadurch weniger Modelle nachladen.
- Krater erscheinen als Ganzes, auch wenn direkt daneben der nächste Treffer einschlägt. Dünne Wände zeigen weniger dunkle Kerben. Teppiche, Tische und Muster in Winterdorf, Abtei und Hafenkneipe haben glattere Kanten.
- Die Giebel der Winterhäuser sind geschlossen. Kneipenschild, Plakat und Weihnachtsbaum stehen frei. Im Wohnzimmer steckt kein Blumentopf mehr im anderen.

### [v0.1.0-20261229-090603](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261229-090603) · Neue Kulissen und besser sichtbare Treffer

- Auf Ultra bekommen die Karten mehr eigene Details. Im Bad hängen Handtücher, das Winterhaus hat Fenster und einen Türkranz, und das Riff behält bei jeder Tageszeit seine Unterwasserkulisse. Auf der Piratenkarte hat der Totenkopf jetzt Augenhöhlen, einzelne Zähne und einen Kiefer.
- Auf Ultra verschwindet die Sonne am Horizont hinter dem Meer. Über den Dächern steht nur noch ein Mond. Auch Windmühle, Bergketten und Gasriese sind neu modelliert.
- Nach kurzem Buddeln wechselt die Kamera nur bei ausreichend Platz in die Tunnelansicht. Folgt sie einer weggeschleuderten Katze aus der Nähe, blendet sie störende Gegenstände vor der Katze aus.
- Bei Explosionen verdecken graue Rauchklumpen den Treffer seltener. Die Blitzkugel ist durchsichtiger, und in der Hafenkneipe zieht der Rauch am Gesicht des Wirts vorbei.
- Schalen und Kissen zeigen weniger scharfe Kerben. Die Änderung betrifft die sichtbare Oberfläche. Die Kollision bleibt gleich.

## 28. Dezember 2026

### [v0.1.0-20261228-230447](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-230447) · Ruhigere Kamera und sicherer Halt

- Die Kamera bremst beim Anflug auf die erste Katze sanfter ab. Auch beim Drehen mit der Maus behält sie ihren Bogen bei.
- Bei weggeschleuderten Katzen folgt die Kamera von derselben Seite. Am Zugende bleibt der Treffer kurz im Bild, damit die Ansicht beim Wechsel seltener zum Schützen zurückspringt.
- Zu weit entfernten eigenen Katzen wechselt das Bild direkt. Die Schulteransicht steht meist schon vor der Übergabe der Steuerung. Bei engen Wänden bleibt die Waffe beim Wechsel zur Schulter besser sichtbar.
- An steilen Hängen hüpfen Katzen seltener auf der Stelle und kommen besser an Felsen vorbei. Auf den Fähren der Piratenkarte behalten sie am Schiffsrumpf zuverlässiger den Halt.

### [v0.1.0-20261228-201037](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-201037) · Fassaden, Berge und Bäume

- Auf Ultra zeigen Wände und Dächer Ziegel, Holz, Putz und Naturstein mit Relief. Fenster spiegeln die Umgebung. Die Kulissen aller 13 Karten wurden überarbeitet.
- Berge und Hügel bekommen Grate, Rinnen und Schnee. Laub, Tannen, Efeu und Schilf sind feiner ausgearbeitet. Auf der Winterkarte hängt der Baumschmuck jetzt an verzweigten Ästen.
- Auf Low bleibt die Geometrie gleich. Im Garten ändern sich einzelne Gebäudefarben. Die Positionen der Hindernisse und die Spielregeln bleiben unverändert.

### [v0.1.0-20261228-191303](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-191303) · Fairere Bots, ruhigere Kamera und neue Landschaften

- Bots steuern Kisten erst an, wenn sie gelandet sind und stillstehen. Ihre Reaktionszeit variiert.
- Die Kamera schwenkt bei Bot-Wechseln und nach Schüssen sanfter. **Ruhige Kamera** wechselt direkt zur nächsten Katze. An Kratern und hinter Geschossen bleibt die Sicht häufiger frei.
- Beim Absprung von der Fähre nimmt die Katze deren Tempo mit. Am Schiffsrumpf bleibt der zusätzliche Schub aus, wenn das Deck unter ihr weggleitet.
- Zehn Bodenmaterialien zeigen mehr Relief. Auf Ultra sehen Pflanzen, Steine und gealterte Kulissen natürlicher aus. Am Kartenrand verschwindet die Kulisse seltener. Auf der Raumstation schweben Solargitter nach Einschlägen seltener in der Luft.
- Die automatische Grafikstufe berücksichtigt bei mehreren Grafikkarten die bevorzugte Hardware-GPU. Nach einem fehlgeschlagenen Update erklärt das Spiel beide Wege für den nächsten Versuch.

### [v0.1.0-20261228-161008](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-161008) · Kamerafahrten, Teamringe und Fähre

- Die Kamera fliegt beim Start direkt zur ersten Katze. Bei weiten Schüssen folgt sie dem Geschoss mit weniger Richtungswechseln. Unter Überhängen und beim Fallen hält sie mehr Abstand zum Fell.
- Hinter ausgeblendeten Hindernissen bleibt der Teamring sichtbar. Im Siegerbild verdecken Kisten die Gewinnerkatze seltener.
- An Steilhängen zittern Katze und Teamring weniger. Katzen bleiben seltener an Wänden hängen und springen unter leichten Überhängen zuverlässiger ab.
- Auf der Piratenkarte kannst du von der Fähre abspringen, auch wenn sie dich gegen den Schiffsrumpf schiebt. Beim aktiven Laufen gegen die Schiffswand kann es noch ruckeln.

### [v0.1.0-20261228-133741](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-133741) · Bewegung, Kamera und Katzenklappen

- Katzen gleiten leichter an Fässern, Regalen und Wänden vorbei. Bis zu einer Zehntelsekunde nach dem Verlassen einer Kante kannst du noch springen oder einen Rückwärtssalto machen.
- An Hängen, im Tunnel und am Wollseil sucht die Kamera freie Sicht. Wenn eine Katze zurück in einen Krater fällt, hebt sich die Kamera früher. Signalrauch verdeckt seltener das Geschehen.
- Das Kater-Ass zeigt **SCHARF!** an, sobald du es zünden kannst. Beim Saugroboter warnt die Zielansicht vor einem möglichen Selbsttreffer direkt an einer Wand.
- Fehlt der Boden am Ausgang einer Katzenklappe, fällt die Katze hindurch und kann landen. Die Endlosschleife zwischen den Klappen ist behoben.
- Im Rennen zeigt die Missionstafel die Zielrichtung. Die Liga übernimmt die Flutwertung der Karte. Lange Namen haben im Siegerbild mehr Platz.

### [v0.1.0-20261228-091445](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-091445) · Einschläge, Schaumschlacht und Online-Ergebnis

- Bei verdeckten Einschlägen sucht die Kamera seitlich nach freier Sicht. Beim Tsunami folgt sie der Welle, bis du deine Katze bewegst. Auf der Übersichtskarte bleibt Platz um das Fadenkreuz.
- Gehen in der **Schaumschlacht** alle Teams gleichzeitig unter, zählen im freien Spiel zuerst die Katzen und danach die Lebenspunkte unmittelbar vor der Flut. Bei Gleichstand bleibt es beim Remis. Mit **T** kannst du vor der Partie das klassische Remis wählen.
- Sobald alle Gäste das Ergebnis bestätigt haben, verschwindet „wird übertragen“. Der Raum bleibt für die Revanche offen.

### [v0.1.0-20261228-081352](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-081352) · Kampagne, Waffen und Wetter

- Das Ergebnis erklärt, warum eine Mission oder ein Rennen verloren ging. Im Finale bekommt Lady Velvet ihre zweite Wasserrettung.
- Fauch-Jet und Wollseil richten sich nach dem Laufen zuverlässiger aus. Beim Spielen an einem PC wartet die Übergabe auch nach einem Botzug auf die nächste Person.
- Granaten kommen in Ecken besser zur Ruhe. Die Saugroboter-Bombe überwindet mehr Stufen. Die Minz-Streubombe verteilt ihre Ladungen rund ums Ziel und hat den gleichen Wirkungsradius wie die Haarballgranate.
- Bots prüfen den Weg des Sprenghunds, berücksichtigen die zeitversetzten Explosionen der Thunfisch-Kette und setzen die Laserpunkt-Rakete an Ufern gezielter ein.
- Himmel und Tageszeit passen zur Mission. Regen, Schnee und Wirkungsradien sind besser sichtbar. Der Team-Editor bietet mehr Platz für Namen.

## 27. Dezember 2026

### [v0.1.0-20261227-204344](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261227-204344) · Fauch-Jet, Fallschirm und Flut-KI

- Am Boden kannst du den Fauch-Jet per Klick vorbereiten. Erst **W**, **S** oder die **Leertaste** verbrauchen eine Ladung. Drehen und Abbrechen sind kostenlos. In der Luft startet der Jet sofort.
- Nach harmlosen Sprüngen und Salti bleibt der Fallschirm erhalten. Die Laufweite des Sprenghunds hängt nicht mehr von der Zeit ab, die du zum Zielen brauchst.
- Die Katzenminzwolke verwirrt nur noch Gegner. Die Hilfe zum Saugmonster warnt vor Schaden am eigenen Team.
- Bots berücksichtigen bei Flucht, Jetlandung und Teleport, wie hoch das Wasser beim nächsten Zug derselben Katze stehen wird. Im Koop erscheint beim Flutsieg gegen die Duchess die passende Meldung.

### [v0.1.0-20261227-134437](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261227-134437) · Spieltempo, Flugzeit und Waffen

- Der Fauch-Jet bietet neun Sekunden Schub. Gleiten spart Treibstoff und Kontrollpunkte im Rennen füllen den Tank wieder auf.
- Das Mega-Wollknäuel rollt auf freier Bahn bis zum Hindernis, zur Wasserlinie oder zum Kartenrand.
- Die Startkamera lässt mehr Zeit zur Orientierung. Bots zeigen vor dem Schuss ihre Waffe und zielen ruhiger.
- Die Maus reagiert bei Waffenauswahl und Zielen schneller. Mit **Umschalt** kannst du fein zielen.
- Der Flammenwerfer zeigt einen Feuerstrahl mit Glut und Rauch. Die Menümusik wurde um 6 dB angehoben. Deine Lautstärkeeinstellungen bleiben erhalten.

### [v0.1.0-20261227-113520](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261227-113520) · Erste Windows-Ausgabe auf GitHub

- Über **F2 → Updates** kannst du ohne GitHub-Konto nach neuen Windows-Versionen suchen. Der Updater prüft das Paket, übernimmt Teams und Einstellungen und sichert die bisherige Installation.
- Mit **ZIP auswählen** kannst du ein Paket offline installieren. In der Online-Lobby ist der Versionsabgleich über **Version laden** möglich.
- Für den ersten Start entpackst du `Clawtillery-Win64.zip` vollständig und öffnest `ClawtilleryUE.exe`. Für geringere Grafiklast gibt es `Clawtillery-Low.cmd`.
