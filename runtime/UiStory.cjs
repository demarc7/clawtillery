'use strict';
// English display text for the campaign: frame.book (all missions) and frame.chapter (the running one).
// Called at the very last UI boundary and only for English. The input is never changed: only objects
// whose text differs are copied, and unknown text passes through as it is.

// German title -> [English title, English story]. Boss names and "Optional:" stay verbatim.
const MISSIONS = new Map([
  // Zaunkrieg
  ["Zaungäste", ["On the Fence",
    "The Trash Can Bandits have hung their rag on our garden fence. Let's show them the Porch Paws can do more than doze in the sun. Preferably before snack time."]],
  ["Wollnachhilfe", ["Remedial Yarn",
    "Old Tom insists: nobody joins the next scrap without landing a Yarn Rocket first. 25 damage in three turns. He's watching, and he's already not impressed."]],
  ["Der Dosenraub", ["The Can Heist",
    "The Bandits are hoarding sardine cans on the kitchen counter. Shove them into the spilled milk before the humans come home and blame us, as usual."]],
  ["Drachenjagd", ["Kite Chase",
    "Optional: A fish-shaped kite is stuck in the big tree in the middle. Climb up to it before time runs out. Nobody needs it. That's not the point."]],
  ["Ersitzungsrecht", ["Squatters' Rights",
    "It has always been so: whoever sits in the middle of the lawn owns the garden. Put your paws there and keep them there. The tradition is silly, but it's ours."]],
  ["Polsterschlacht", ["Pillow Fight",
    "The Bandits have snuck into the living room and are shredding the good cushions. The ones that only come out for guests. This gets settled up close."]],
  ["Abgelaufen", ["Expired",
    "The Bandits have regrouped and barricaded the kitchen. Annoyingly, they shoot back better now. Drive them out before the milk goes sour."]],
  ["Der krumme Deckel", ["The Bent Lid",
    "Big Biscuit, boss of the Bandits, is a round, rumbling tabby who sat on the trash can lid until it gave in. Knock him over in the rain and the fence is ours."]],

  // Ebbe
  ["Der Fischspur nach", ["Follow the Fish",
    "Big Biscuit swears his cans come from the Harbor Toms, who have their paws on the harbor's fish trade. Time to visit the docks. Breathe through your mouth."]],
  ["Neffenschießen", ["Outshoot the Nephews",
    "A friendly fishmonger will tell us what she knows if we outshoot her nephews. 35 damage in three turns. She says the boys can take it."]],
  ["Sprottenlauf", ["Sprat Sprint",
    "Optional: A crate of smuggled sprats is stuck in the tree on the central island. Dash across the wet docks before the tide comes in. And best not ask who smuggled them."]],
  ["Zwischen den Melonen", ["Melon Melee",
    "The Harbor Toms' bruisers have boxed us in between the fruit stalls. No room for rockets, so this gets personal. Mind the bananas."]],
  ["Sperrstund'", ["Closing Time",
    "After hours, the Harbor Toms stash their loot behind the aquariums. Crash the night shift. The fish have seen everything and never said a word."]],
  ["Anlegerecht", ["Docking Rights",
    "Every fishing boat docks at the central island. Build yourself a high perch there and end two of your turns on top. The gulls are watching very closely."]],
  ["Morsche Planken", ["Rotten Planks",
    "The Harbor Toms have retreated to their pirate wreck. Soften up the deck crew with 45 damage of artillery fire. The hull is half sunk anyway. Help it along a little."]],
  ["Käpt'n Einaug", ["Captain One-Eye",
    "Captain Kipper, a one-eyed sea dog of a cat, claims he once wolfed down a whole salmon. Sink the captain in 15 rounds, before his crew gets back. Probably from the pub."]],

  // Kaltfront
  ["Kalte Spur", ["Cold Trail",
    "Kipper was bribed by the Frostpaw Syndicate: fluffy mountain cats who hate the cold less than they hate us. Follow the paw prints. And bundle up."]],
  ["Dachinspektion", ["Roof Inspection",
    "Frostpaw scouts are warming their backsides on the chimney. Clear the roofs in 12 rounds, before they raise the alarm. Mind the gutter."]],
  ["Heiß und grantig", ["Hot and Cranky",
    "Their scouts are thawing out in the bathhouse. Corner them on the slippery tiles and shove them into the water. Cats hate baths. That's exactly the point."]],
  ["Makrele retour", ["Return of the Mackerel",
    "Optional: To mock us, the Syndicate has hung a frozen mackerel in our own garden tree. Slide across the ice and take it back. On principle. And for the mackerel."]],
  ["Seitenwind", ["Crosswind",
    "The snowfield is wide open and the wind bends every shot. Hit the Syndicate's sentries for 55 damage in three turns. Aim into the wind and hope."]],
  ["Winterquartier", ["Winter Quarters",
    "The Syndicate wants our garden as its winter quarters. Fortify the middle of the lawn and end two of your turns there. The rent is not negotiable."]],
  ["Wellnessabend", ["Spa Night",
    "The whole Syndicate has gathered at the bathhouse for spa night. Crash it with everything we've got. And leave a bad review on the way out."]],
  ["Tauwetter", ["The Thaw",
    "Beneath all that white fluff, Duchess Snowpuff has the coldest stare in town. Melt the Duchess in 15 rounds, before she vanishes into the blizzard."]],

  // Die feine Gesellschaft
  ["Feine Leut'", ["Fancy Folk",
    "Duchess Snowpuff confesses: the Velvet Collar paid every gang to fight us. Their pampered cats are inviting us to so-called negotiations in the living room."]],
  ["Giebelschützen", ["Gable Snipers",
    "Velvet Collar sharpshooters are lounging on the moonlit gables. Shoot back and land 65 damage in three turns. Spoil their evening."]],
  ["Sturmlauf", ["Storm Run",
    "Optional: Our old friends from the harbor have hidden a map of the Velvet Collar's launch pad in the tree on the central island. Grab it in the storm. And don't get blown away."]],
  ["In der Speis", ["In the Pantry",
    "Sir Whiskerton, butler to the Velvet Collar, guards the pantry with silver-tray reflexes. Bring him to his knees between the counters in 14 rounds."]],
  ["Aquarium-Finale", ["Aquarium Finale",
    "The Velvet Collar's elite guard has dug in at the aquarium for a last stand. Every fin and every filter is fair game. The fish are on our side. Probably."]],
  ["Alle schauen zu", ["All Eyes on Us",
    "Every gang in town wants to see who runs the harbor. End three of your turns on the central island and they'll follow us. No pressure."]],
  ["Kartonorbit", ["Cardboard Orbit",
    "Lady Velvet has fled to her cardboard space station, and the defenders are floating into position. Hit them for 75 damage before the airlock closes."]],
  ["Letzte Runde", ["Last Round",
    "Lady Velvet, the mastermind in the silk collar, set every alley against every other so she could own them all in the end. Finish it among the stars and bring the whole neighborhood home."]]
]);

const CHAPTERS = new Map([
  ['Zaunkrieg', 'Fence War'],
  ['Ebbe', 'Low Tide'],
  ['Kaltfront', 'Cold Front'],
  ['Die feine Gesellschaft', 'High Society']
]);

const SKILL = {leicht: 'easy', mittel: 'medium', schwer: 'hard'};
const many = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
const within = rounds => rounds ? ` in ${many(rounds, 'round')}` : '';

// Rules are [pattern, English from its groups]. The first match wins, so "Alle Gegner" precedes the boss.
const AIM = [
  [/^Alle Gegner(?: in (\d+) Runden)? besiegen$/, n => `Defeat all rivals${within(n)}`],
  [/^(.+?)(?: in (\d+) Runden)? besiegen$/, (boss, n) => `Defeat ${boss}${within(n)}`],
  [/^In (\d+) Sekunden zum Baum in der Mitte$/, n => `Reach the center tree in ${many(n, 'second')}`],
  [/^In (\d+) Sekunden über alle Wegpunkte zum Baum$/, n => `Reach the tree via all waypoints in ${many(n, 'second')}`],
  [/^Einen eigenen Zug in der Mitte beenden$/, () => 'End one of your turns in the center'],
  [/^(\d+) eigene Züge in der Mitte beenden$/, n => `End ${n} of your turns in the center`],
  [/^Mit der Wollrakete (\d+) Schaden in (\d+) Zügen$/, (n, turns) => `Deal ${n} damage with Yarn Rockets in ${many(turns, 'turn')}`],
  [/^In (\d+) Zügen mindestens (\d+) Schaden anrichten$/, (turns, n) => `Deal at least ${n} damage in ${many(turns, 'turn')}`]
];

const FACTS = [
  [/^Eine Katze gegen die Uhr · (\d+) Sekunden$/, n => `One cat against the clock · ${many(n, 'second')}`],
  [/^(\d+) Katzen gegen (.+) · (leicht|mittel|schwer)$/, (n, boss, skill) => `${many(n, 'cat')} vs. ${boss} · ${SKILL[skill]}`],
  [/^Katzen pro Team: (\d+) · Gegner: (leicht|mittel|schwer)$/, (n, skill) => `Cats per team: ${n} · Rivals: ${SKILL[skill]}`]
];

// The status is a row of parts joined by " · ". Each part is translated on its own.
const STATUS = [
  [/^(\d+) Gegner übrig$/, n => `${many(n, 'rival')} left`],
  [/^Runde (\d+) von (\d+)$/, (n, of) => `Round ${n} of ${of}`],
  [/^(.+): (\d+) LP$/, (boss, hp) => `${boss}: ${hp} HP`],
  [/^(.+) besiegt$/, boss => `${boss} defeated`],
  [/^Etappe (\d+) von (\d+)$/, (n, of) => `Leg ${n} of ${of}`],
  [/^(\d+) von (\d+) (?:Zug|Zügen) gehalten$/, (n, of) => `${n} of ${many(of, 'turn')} held`],
  [/^(\d+) von (\d+) Schaden$/, (n, of) => `${n} of ${of} damage`],
  [/^Wollrakete (\d+)\/(\d+)$/, (n, of) => `Yarn Rocket ${n}/${of}`],
  [/^Zug (\d+) von (\d+)$/, (n, of) => `Turn ${n} of ${of}`],
  [/^Züge (\d+) von (\d+)$/, (n, of) => `Turns ${n} of ${of}`],
  [/^Ziel ist oben!$/, () => 'Goal is above you!'],
  [/^Ziel hinter dir$/, () => 'Goal behind you'],
  [/^Ziel rechts$/, () => 'Goal to your right'],
  [/^Ziel links$/, () => 'Goal to your left']
];

const LOST = [
  [/^Zeit abgelaufen!$/, () => "Time's up!"],
  [/^Ins Wasser gefallen!$/, () => 'You fell in the water!'],
  [/^Landung verpatzt!$/, () => 'Missed the landing!'],
  [/^Baum verfehlt!$/, () => 'You missed the tree!'],
  [/^Mission gescheitert!$/, () => 'Mission failed!']
];

const WHY = [
  [/^Der Gegner hat sich die Mitte geholt\.$/, () => 'The rivals took the center.'],
  [/^Nur (\d+) von (\d+) Schaden geschafft\.$/, (n, of) => `Only ${n} of ${of} damage dealt.`],
  [/^Die letzte Runde ist vorbei\.$/, () => 'The final round is over.']
];

// The coach of mission 1, see coach() in Host.cjs.
const HINTS = new Map([
  ['Ziel passt. Linke Maustaste halten, bei 56 % loslassen.', 'Aim is set. Hold the left mouse button and release at 56%.'],
  ['Bei der weißen Marke loslassen (56 %).', 'Release at the white mark (56%).'],
  ['Zu kurz. Halte die linke Maustaste länger.', 'Too short. Hold the left mouse button longer.'],
  ['Q + Umschalt zum Feinzielen. R höher, F tiefer.', 'Q + Shift for fine aim. R aims higher, F lower.'],
  ['Ein Linksklick pro Schuss. Du hast zwei Schüsse.', 'Left-click once per shot. You have two shots.'],
  ['Noch ein Schuss. Erneut links klicken.', 'One shot left. Left-click again.'],
  ['Zünder mit 1–5 wählen. H ändert den Abprall.', 'Set the fuse with 1–5. H changes the bounce.'],
  ['Zu weit. Lass die linke Maustaste früher los.', 'Too far. Release the left mouse button sooner.'],
  ["Zeit abgelaufen!","Time's up!"],
  ["Nur eine Utility pro Zug.","Only one utility per turn."],
  ["Nur eine Minzwolke pro Zug.","Only one mint cloud per turn."],
  ["Nur ein Platztausch pro Zug.","Only one swap per turn."],
  ["Der Mitternachtskater ist schon wach.","The Midnight Tom is already awake."],
  ["Der Mitternachtskater erwacht. Noch drei Glockenschläge.","The Midnight Tom awakens. Three tolls to go."],
  ["Erster Glockenschlag. Noch zwei.","First toll. Two to go."],
  ["Zweiter Glockenschlag. Noch einer!","Second toll. One to go!"],
  ["Die Maske ist zerbrochen. Jetzt sucht er den Träger!","The mask is broken. Now he comes for the wearer!"],
  ["Mama ruft: Wellness-Schinken ist fertig!","Mum calls: Wellness Ham is ready!"],
  ["Keine Munition!","Out of ammo!"],
  ["Wähle ein Ziel auf der Karte.","Pick a target on the map."],
  ["Setze zuerst den Laserpunkt auf der Karte.","Place the laser dot on the map first."],
  ["Hier gibt es nichts zu kratzen.","Nothing to dig here."],
  ["Zu hoch gezielt. Ziel tiefer oder auf eine Wand!","Aimed too high. Aim lower or at a wall!"],
  ["Das Seil hat keinen Halt gefunden.","The rope couldn't latch on."],
  ["Festes Land wählen","Choose solid ground"],
  ["Punkt auf trockenen Boden setzen","Place the marker on dry land"],
  ["Zu nah am Wasser","Too close to the water"],
  ["Kein Platz zum Landen","No room to land"],
  ["Landepunkt besetzt","Landing spot occupied"],
  ["Klick direkt auf eine Katze","Click right on a cat"],
  ["Der Schuss ist ins Wasser gefallen.","Your shot landed in the water."],
  ["Zu wenig Kraft. Halte Feuern länger gedrückt.","Not enough power. Hold fire longer."],
  ["Zu nah! Deine Katze war im Explosionsradius.","Too close! Your cat was in the blast radius."],
  ["Der Wind hat den Schuss abgetrieben.","The wind blew your shot off course."],
  ['WASD · Lauf nach dem Schuss in Deckung!', 'WASD · Run for cover after your shot!'],
  ['Loslassen zum Feuern. Volle Kraft löst selbst aus.', 'Release to fire. Full power fires on its own.'],
  ['Q zum Zielen. Linke Maustaste für Kraft halten.', 'Q to aim. Hold left mouse button for power.'],
  ['Der Wind drückt die Rakete in Pfeilrichtung.', 'The wind pushes the rocket along the arrow.'],
  ['Linke Maustaste halten und zum Feuern loslassen.', 'Hold left mouse button, then release to fire.']
]);

function apply(rules, text) {
  for (const [pattern, english] of rules) {
    const hit = pattern.exec(text);
    if (hit) return english(...hit.slice(1));
  }
  return text;
}

const PAGE = {
  title: text => MISSIONS.get(text)?.[0] ?? text,
  story: (text, page) => MISSIONS.get(page.title)?.[1] ?? text,
  chapter: text => CHAPTERS.get(text) ?? text,
  aim: text => apply(AIM, text),
  facts: text => apply(FACTS, text)
};
const CHAPTER = {
  status: text => text.split(' · ').map(part => apply(STATUS, part)).join(' · '),
  hint: text => HINTS.get(text) ?? text.replace(/^(.+) steht im Weg\.$/, (_, name) =>
    (name === 'Eine Katze' ? 'A cat' : name) + ' is in the way.'),
  lost: text => apply(LOST, text),
  why: text => apply(WHY, text)
};

// Returns source itself unless one of its fields really changes.
function patch(source, fields) {
  if (!source || typeof source !== 'object') return source;
  let result = source;
  for (const key of Object.keys(fields)) {
    const text = source[key];
    if (typeof text !== 'string' || !text) continue;
    const english = fields[key](text, source);
    if (english === text) continue;
    if (result === source) result = {...source};
    result[key] = english;
  }
  return result;
}

function patchBook(book) {
  if (!Array.isArray(book)) return book;
  const pages = book.map(page => patch(page, PAGE));
  return pages.some((page, i) => page !== book[i]) ? pages : book;
}

module.exports = function (frame) {
  if (!frame || typeof frame !== 'object') return frame;
  const book = patchBook(frame.book), chapter = patch(frame.chapter, CHAPTER);
  if (book === frame.book && chapter === frame.chapter) return frame;
  const result = {...frame};
  if (book !== frame.book) result.book = book;
  if (chapter !== frame.chapter) result.chapter = chapter;
  return result;
};
