/* Clawtillery — campaign: "Turf Tales", 32 missions in 4 chapters (player-facing text in German, de-AT flavour).
 * Die Verandapfoten aus der Ahorngasse nehmen es mit den rivalisierenden Katzenbanden der Gegend auf.
 *   Chapter 1 (1-8)   Zaunkrieg               — vs die Mistkübel-Banditen
 *   Chapter 2 (9-16)  Ebbe                    — vs die Hafenkater
 *   Chapter 3 (17-24) Kaltfront               — vs das Frostpfoten-Syndikat
 *   Chapter 4 (25-32) Die feine Gesellschaft  — vs das Samthalsband
 * Mission fields: { title, story, level, seed, goal, limit, cats, hp, cpu, scheme, sky, weather }
 *   goal 'win'       beat the CPU within `limit` rounds (0 = unlimited)
 *   goal 'race'      reach the marked central tree within `limit` seconds (cats = 1; optional side jobs)
 *   goal 'crown'     hold the centre at the end of your own turn `limit` times
 *   goal 'boss'      beat one big boosted-HP cat within `limit` rounds (0 = unlimited). `boss` is the boss cat's story name
 *                    (kept verbatim: rules.js keys the boss look on it and every boss story must contain it)
 *   goal 'precision' deal at least `limit` total damage in 3 turns using artillery
 * Side jobs start their story with "Optional:" (book.js shows them as Nebenauftrag). */
'use strict';
(function (global) {
  const CT = global.CT = global.CT || {};

  CT.MISSIONS = [
    // ---------------- Kapitel 1: Zaunkrieg ----------------
    { title: "Zaungäste", story: "Die Mistkübel-Banditen haben ihr Fetzerl auf unseren Gartenzaun g'hängt. Zeigen wir ihnen, dass die Verandapfoten mehr können als in der Sonn' dösen. Am besten noch vor der Jause.",
      level: 'backyard', seed: 1198, goal: 'win', limit: 0, cats: 2, hp: 100, cpu: 1, scheme: 'standard', sky: 'day', weather: 'clear' },
    { title: "Wollnachhilfe", story: "Der alte Tom besteht drauf: Wer zur nächsten Rauferei will, bringt zuerst eine Wollrakete ins Ziel. 25 Schaden in drei Zügen. Er schaut zu und ist jetzt schon nicht beeindruckt.",
      level: 'backyard', seed: 1137, goal: 'precision', precisionWeapon: 'yarnRocket', limit: 25, cats: 3, hp: 100, cpu: 1, scheme: 'artillery', sky: 'day', weather: 'clear' },
    { title: "Der Dosenraub", story: "Die Banditen horten Sardinendosen auf der Küchenanrichte. Schupf sie in die verschüttete Milch, bevor die Menschen heimkommen und wie immer uns die Schuld geben.",
      level: 'kitchen', seed: 1212, goal: 'win', limit: 10, cats: 2, hp: 100, cpu: 1, scheme: 'standard', sky: 'day', weather: 'clear' },
    { title: "Drachenjagd", story: "Optional: Im großen Baum in der Mitte hängt ein Drachen in Fischform fest. Kletter rechtzeitig zum Drachen hinauf. Braucht kein Mensch. Darum geht's aber nicht.",
      level: 'backyard', seed: 1258, goal: 'race', limit: 75, cats: 1, hp: 100, cpu: 1, scheme: 'standard', sky: 'sunset', weather: 'clear' },
    { title: "Ersitzungsrecht", story: "Seit jeher gilt: Wer mitten am Rasen sitzt, dem g'hört der Garten. Setz deine Pfoten dorthin und lass sie dort. Die Tradition ist deppert, aber sie ist unsere.",
      level: 'backyard', seed: 1304, goal: 'crown', limit: 1, cats: 3, hp: 100, cpu: 1, scheme: 'builders', sky: 'day', weather: 'clear' },
    { title: "Polsterschlacht", story: "Die Banditen haben sich ins Wohnzimmer g'schlichen und zerfetzen die guten Polster. Die, die nur für Besuch rausgeholt werden. Das wird aus nächster Nähe geregelt.",
      level: 'lounge', seed: 1349, goal: 'win', limit: 0, cats: 3, hp: 80, cpu: 1, scheme: 'brawl', sky: 'sunset', weather: 'clear' },
    { title: "Abgelaufen", story: "Die Banditen haben sich neu formiert und die Küche verbarrikadiert. Blöderweise schießen sie jetzt besser zurück. Vertreib sie, bevor die Milch sauer wird.",
      level: 'kitchen', seed: 1423, goal: 'win', limit: 12, cats: 3, hp: 80, cpu: 2, scheme: 'standard', sky: 'night', weather: 'clear' },
    { title: "Der krumme Deckel", story: "Big Biscuit, der Chef der Banditen, ist ein runder, brummender Tigerkater, der so lang auf dem Mistkübeldeckel g'sessen ist, bis der nachgegeben hat. Wirf ihn im Regen um, dann g'hört der Zaun uns.",
      level: 'backyard', seed: 1477, goal: 'boss', boss: 'Big Biscuit', limit: 0, cats: 3, hp: 100, cpu: 1, scheme: 'standard', sky: 'sunset', weather: 'rain' },

    // ---------------- Kapitel 2: Ebbe ----------------
    { title: "Der Fischspur nach", story: "Big Biscuit schwört, seine Dosen stammen von den Hafenkatern, die am Hafen den Fischhandel in der Pfote haben. Zeit für einen Besuch an den Stegen. Atmet durch den Mund.",
      level: 'harbor', seed: 2103, goal: 'win', limit: 0, cats: 3, hp: 100, cpu: 2, scheme: 'standard', sky: 'day', weather: 'clear' },
    { title: "Neffenschießen", story: "Eine freundliche Fischhändlerin verrät uns, was sie weiß, wenn wir besser schießen als ihre Neffen. 35 Schaden in drei Zügen. Sie meint, die Buben halten das schon aus.",
      level: 'market', seed: 2141, goal: 'precision', limit: 35, cats: 3, hp: 100, cpu: 2, scheme: 'artillery', sky: 'day', weather: 'clear' },
    { title: "Sprottenlauf", story: "Optional: Im Baum auf der Mittelinsel steckt eine Kiste geschmuggelter Sprotten. Flitz über die nassen Stege, bevor die Flut kommt. Und frag lieber nicht, wer sie geschmuggelt hat.",
      level: 'harbor', seed: 2187, goal: 'race', route: [[480,960]], limit: 90, cats: 1, hp: 100, cpu: 2, scheme: 'standard', sky: 'day', weather: 'rain' },
    { title: "Zwischen den Melonen", story: "Die Schläger der Hafenkater haben uns zwischen den Obstständen eingekesselt. Kein Platz für Raketen, also wird's persönlich. Obacht auf die Bananen.",
      level: 'market', seed: 2236, goal: 'win', limit: 12, cats: 2, hp: 80, cpu: 2, scheme: 'brawl', sky: 'sunset', weather: 'clear' },
    { title: "Sperrstund'", story: "Nach Ladenschluss bunkern die Hafenkater ihre Beute hinter den Aquarien. Sprengt die Nachtschicht. Die Fische haben schon alles g'sehen und nie ein Wort g'sagt.",
      level: 'aquarium', seed: 2290, goal: 'win', limit: 0, cats: 3, hp: 100, cpu: 2, scheme: 'standard', sky: 'night', weather: 'clear' },
    { title: "Anlegerecht", story: "Jedes Fischerboot legt an der Mittelinsel an. Bau dir dort einen Hochsitz und beende zwei deiner Züge oben. Die Möwen schauen ganz genau zu.",
      level: 'harbor', seed: 2344, goal: 'crown', limit: 2, cats: 3, hp: 100, cpu: 2, scheme: 'builders', sky: 'sunset', weather: 'clear' },
    { title: "Morsche Planken", story: "Die Hafenkater haben sich auf ihr Piratenwrack zurückgezogen. Weich die Deckmannschaft mit 45 Schaden Artilleriefeuer auf. Der Rumpf ist eh schon halb versunken. Hilf ein bisserl nach.",
      level: 'pirates', seed: 2398, goal: 'precision', limit: 45, cats: 4, hp: 100, cpu: 2, scheme: 'artillery', sky: 'sunset', weather: 'rain' },
    { title: "Käpt'n Einaug", story: "Captain Kipper, ein einäugiger Hundling, behauptet, er hätt' einmal einen ganzen Lachs verdrückt. Versenk den Käpt'n in 15 Runden, bevor seine Mannschaft zurückkommt. Vermutlich vom Wirtshaus.",
      level: 'pirates', seed: 2451, goal: 'boss', boss: 'Captain Kipper', limit: 15, cats: 4, hp: 100, cpu: 2, scheme: 'mayhem', sky: 'night', weather: 'rain' },

    // ---------------- Kapitel 3: Kaltfront ----------------
    { title: "Kalte Spur", story: "Kipper wurde vom Frostpfoten-Syndikat geschmiert: flauschige Bergkatzen, die die Kälte weniger hassen als uns. Folgt den Pfotenabdrücken. Und zieht euch warm an.",
      level: 'winter', seed: 3109, goal: 'win', limit: 0, cats: 3, hp: 100, cpu: 2, scheme: 'standard', sky: 'day', weather: 'snow' },
    { title: "Dachinspektion", story: "Späher der Frostpfoten wärmen sich am Rauchfang den Hintern. Räum die Dächer in 12 Runden, bevor Alarm geschlagen wird. Obacht bei der Dachrinne.",
      level: 'rooftops', seed: 3152, goal: 'win', limit: 12, cats: 3, hp: 80, cpu: 2, scheme: 'standard', sky: 'night', weather: 'snow' },
    { title: "Heiß und grantig", story: "Ihre Späher tauen im Badehaus auf. Treib sie auf den rutschigen Fliesen in die Enge und schubs sie ins Wasser. Katzen hassen Baden. Genau darum geht's.",
      level: 'bath', seed: 3212, goal: 'win', limit: 12, cats: 2, hp: 100, cpu: 2, scheme: 'brawl', sky: 'day', weather: 'clear' },
    { title: "Makrele retour", story: "Optional: Das Syndikat hat uns zum Hohn eine gefrorene Makrele in den eigenen Gartenbaum g'hängt. Schlitter übers Eis und hol sie zurück. Aus Prinzip. Und wegen der Makrele.",
      level: 'backyard', seed: 3263, goal: 'race', route: [[480,960],[960,960]], limit: 60, cats: 1, hp: 100, cpu: 2, scheme: 'standard', sky: 'day', weather: 'snow' },
    { title: "Seitenwind", story: "Das Schneefeld ist weit offen und der Wind biegt jeden Schuss. Erwisch die Wachposten des Syndikats für 55 Schaden in drei Zügen. Gegen den Wind zielen und hoffen.",
      level: 'winter', seed: 3318, goal: 'precision', limit: 55, cats: 3, hp: 100, cpu: 2, scheme: 'artillery', sky: 'day', weather: 'snow' },
    { title: "Winterquartier", story: "Das Syndikat will unseren Garten als Winterquartier. Befestig die Rasenmitte und beende zwei deiner Züge dort. Über die Miete wird nicht verhandelt.",
      level: 'backyard', seed: 3371, goal: 'crown', limit: 2, cats: 3, hp: 100, cpu: 3, scheme: 'builders', sky: 'sunset', weather: 'snow' },
    { title: "Wellnessabend", story: "Das ganze Syndikat hat sich zum Wellnessabend im Badehaus versammelt. Platzt mit allem rein, was wir haben. Und hinterlasst beim Rausgehen eine schlechte Bewertung.",
      level: 'bath', seed: 3425, goal: 'win', limit: 0, cats: 4, hp: 80, cpu: 3, scheme: 'mayhem', sky: 'sunset', weather: 'clear' },
    { title: "Tauwetter", story: "Unter dem ganzen weißen Flaum hat Duchess Snowpuff den kältesten Blick der Stadt. Bring die Herzogin in 15 Runden zum Schmelzen, bevor sie im Schneesturm verschwindet.",
      level: 'winter', seed: 3479, goal: 'boss', boss: 'Duchess Snowpuff', limit: 15, cats: 3, hp: 100, cpu: 3, scheme: 'standard', sky: 'night', weather: 'snow' },

    // ---------------- Kapitel 4: Die feine Gesellschaft ----------------
    { title: "Feine Leut'", story: "Duchess Snowpuff gesteht: Das Samthalsband hat jede Bande dafür bezahlt, gegen uns zu kämpfen. Ihre verwöhnten Katzen laden uns zu sogenannten Verhandlungen ins Wohnzimmer.",
      level: 'lounge', seed: 4111, goal: 'win', limit: 14, cats: 3, hp: 100, cpu: 3, scheme: 'standard', sky: 'night', weather: 'clear' },
    { title: "Giebelschützen", story: "Scharfschützen vom Samthalsband räkeln sich auf den mondhellen Giebeln. Schieß zurück und lande 65 Schaden in drei Zügen. Verdirb ihnen den Abend.",
      level: 'rooftops', seed: 4163, goal: 'precision', limit: 65, cats: 4, hp: 100, cpu: 3, scheme: 'artillery', sky: 'night', weather: 'clear' },
    { title: "Sturmlauf", story: "Optional: Unsere alten Freunde vom Hafen haben im Baum auf der Mittelinsel eine Karte der Startrampe vom Samthalsband versteckt. Schnapp sie dir im Sturm. Und lass dich nicht wegblasen.",
      level: 'harbor', seed: 4217, goal: 'race', route: [[640,800],[960,1120],[1120,480]], limit: 50, cats: 1, hp: 100, cpu: 3, scheme: 'standard', sky: 'night', weather: 'rain' },
    { title: "In der Speis", story: "Sir Whiskerton, der Butler vom Samthalsband, bewacht die Speis mit Silbertablett-Reflexen. Zwing ihn zwischen den Anrichten in 14 Runden in die Knie.",
      level: 'kitchen', seed: 4270, goal: 'boss', boss: 'Sir Whiskerton', limit: 14, cats: 4, hp: 80, cpu: 3, scheme: 'builders', sky: 'sunset', weather: 'clear' },
    { title: "Aquarium-Finale", story: "Die Elitegarde vom Samthalsband hat sich im Aquarium zum letzten Gefecht verschanzt. Jede Flosse und jeder Filter ist Freiwild. Die Fische halten zu uns. Wahrscheinlich.",
      level: 'aquarium', seed: 4322, goal: 'win', limit: 12, cats: 4, hp: 60, cpu: 3, scheme: 'mayhem', sky: 'day', weather: 'clear' },
    { title: "Alle schauen zu", story: "Jede Bande der Stadt will sehen, wer am Hafen das Sagen hat. Beende drei deiner Züge auf der Mittelinsel, dann folgen sie uns. Kein Druck.",
      level: 'harbor', seed: 4375, goal: 'crown', limit: 3, cats: 4, hp: 150, cpu: 3, scheme: 'builders', sky: 'sunset', weather: 'rain' },
    { title: "Kartonorbit", story: "Lady Velvet ist in ihre Raumstation aus Karton geflüchtet, und die Verteidiger schweben in Stellung. Triff sie für 75 Schaden, bevor die Luftschleuse zugeht.",
      level: 'orbit', seed: 4429, goal: 'precision', limit: 75, cats: 4, hp: 150, cpu: 3, scheme: 'artillery', sky: 'night', weather: 'clear' },
    { title: "Letzte Runde", story: "Lady Velvet, die Drahtzieherin mit dem Seidenhalsband, hat jede Gasse gegen jede aufgehetzt, um am Ende alle zu besitzen. Beende es zwischen den Sternen und bring die ganze Nachbarschaft heim.",
      level: 'orbit', seed: 4483, goal: 'boss', boss: 'Lady Velvet', limit: 0, cats: 4, hp: 150, cpu: 3, scheme: 'mayhem', sky: 'night', weather: 'clear' },
  ];
})(typeof window !== 'undefined' ? window : globalThis);
