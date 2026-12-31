'use strict';
/* English armory text for a finished frame, see menuView() and frame() in Host.cjs.
 * Call it last, for English only. The input is never changed: only objects with a changed display string are
 * copied, everything else is shared, and a frame without anything to translate is returned as it is.
 * Text that is not known here stays German. weaponRadius, weaponFuse and weaponMinRound are plain numbers. */

// id, German name, English name, German description, English description. The German text is the key and has to
// match core/sim.js and core/rules.js exactly, Tools/UiArmory.test.cjs compares them.
const WEAPONS = [
  // core/sim.js
  ['yarnRocket', 'Wollrakete', 'Yarn Rocket',
    'Schieß ein Knäuel mit Raketenantrieb. Rechne mit dem Wind, denn beim Aufprall fliegt alles in die Luft.',
    'Fire a rocket-powered ball of yarn. Allow for the wind, because everything blows up on impact.'],
  ['laserMissile', 'Laserpunkt-Rakete', 'Laser Dot Rocket',
    'Markier den Punkt. Ziel tief, um unter einem Regal durchzuschlüpfen, oder hoch für einen weiten Bogen.',
    'Mark the spot. Aim low to slip under a shelf, or high for a wide arc.'],
  ['tomcatAce', 'Kater-Ass', 'Tomcat Ace',
    'Klick zum Starten und heb ab. Lenk mit WASD, klick bei SCHARF zum Zünden. Aufschläge knallen immer.',
    'Click to launch and take off. Steer with WASD, click at ARMED to detonate. Crashes always explode.'],
  ['fishbone', 'Grätenbumerang', 'Fishbone Boomerang',
    'Wirf die Gräte, sie fliegt hinaus und schwingt zurück. Pass auf deine eigenen Schnurrhaare auf!',
    'Throw the fishbone and it flies out, then swings back. Mind your own whiskers!'],
  ['hairball', 'Haarballgranate', 'Hairball Grenade',
    'Springt um Ecken und trifft eine größere Fläche als die Wollrakete. Stell den Zünder mit 1–5 ein.',
    'Bounces around corners and hits a larger area than the Yarn Rocket. Set the fuse with 1–5.'],
  ['catnipCluster', 'Minz-Streubombe', 'Catnip Cluster Bomb',
    'Wirf sie und sie zerplatzt in fünf Katzenminz-Minibomben. Geteiltes Leid ist fünffaches Leid.',
    'Throw it and it bursts into five catnip bomblets. Trouble shared is trouble times five.'],
  ['saintBell', 'St. Schnurrs Glocke', "St. Purr's Bell",
    'Wirf sie und gönn ihr drei Sekunden plus kurzen Chor. Der letzte Schlag reißt einen Krater in Domgröße.',
    'Throw it and give it three seconds plus a short choir. The final toll blasts a cathedral-sized crater.'],
  ['sardineSwarm', 'Sardinenschwarm', 'Sardine Swarm',
    'Wirf ihn auf Land oder Wasser. Er teilt sich in fünf Sardinen, die flach dahinhüpfen und nacheinander hochgehen.',
    'Throw it on land or water. It splits into five sardines that skip along low and go off one after another.'],
  ['milkBomb', 'Milchkannen-Bombe', 'Milk Can Bomb',
    'Gewaltig. Setz sie mit Bedacht ein, denn Milch verschütten ist hier das kleinere Problem.',
    'Massive. Use it wisely, because spilled milk is the smaller problem here.'],
  ['clawShotgun', 'Krallenschrot', 'Claw Shotgun',
    'Zwei Schüsse pro Zug. Aus der Nähe stark, auf Distanz kitzelt es nur noch.',
    'Two shots per turn. Strong up close, at range it only tickles.'],
  ['alleySMG', 'Rasselkater-MP', 'Alley Cat SMG',
    'Zehn Schuss, die den Lauf hochreißen. Zieh mit der Maus dagegen. Nah stark, auf Distanz fast wirkungslos.',
    'Ten shots that wrench the barrel up. Pull against it with the mouse. Strong up close, almost useless at range.'],
  ['pawSwipe', 'Pfotenhieb', 'Paw Nudge',
    'Stups die nächste Katze vor dir eine Katzenbreite weiter. Ideal direkt an der Kante. 1 LP Schaden.',
    'Nudge the nearest cat in front of you one cat-width along. Ideal right at the edge. 1 HP damage.'],
  ['blowDryer', 'Föhn', 'Hair Dryer',
    'Ein kurzer Luftstoß schiebt Katzen und Gegenstände im Kegel weg. Je näher, desto stärker.',
    'A short blast of air pushes away cats and objects in the cone. The closer, the stronger.'],
  ['mouseTrap', 'Mausefalle', 'Mousetrap',
    'Leg die Falle aus. Kommt ihr eine Katze zu nah, schnappt sie gnadenlos zu. Pfoten weg!',
    'Set the trap. If a cat gets too close, it snaps shut without mercy. Paws off!'],
  ['tunaTnt', 'Thunfisch-TNT', 'Tuna TNT',
    'Leg die Dose ab und lauf. Nach 5 Sekunden ist von der Umgebung nur noch Katzenfutter übrig.',
    'Drop the can and run. After 5 seconds, all that is left of the surroundings is cat food.'],
  ['roboVac', 'Saugroboter-Bombe', 'Robo-Vac Bomb',
    'Schick einen durchgedrehten Saugroboter los. Zünde ihn mit der Rücktaste. Während des Rückzugs geht auch ein zweiter Linksklick.',
    'Send out a robo-vac gone haywire. Detonate it with Backspace. During the retreat, a second left click works too.'],
  ['fishStrike', 'Fisch-Luftschlag', 'Fish Airstrike',
    'Klick ein Ziel an und fünf gefrorene Fische regnen entlang deiner Blickrichtung herab.',
    'Click a target and five frozen fish rain down along the direction you are facing.'],
  ['sunbeam', 'Sonnenstrahl', 'Sunbeam',
    'Klick auf eine Stelle und ein glühender Sonnenstrahl bohrt sich senkrecht hinab. Sonnenbaden war nie tödlicher.',
    'Click a spot and a blazing sunbeam drills straight down. Sunbathing was never deadlier.'],
  ['teleport', 'Schlafteleporter', 'Nap Teleporter',
    'Klick auf eine freie Stelle und teleportier dich dorthin. Dein Zug geht danach weiter.',
    'Click a free spot and teleport there. Your turn continues afterwards.'],
  ['yarnSwing', 'Wollseil', 'Yarn Rope',
    'Q halten und mit Linksklick einhaken. W/S klettern, A/D schwingen. Viermal gratis umhängen, solange du in der Luft bist. Leertaste zum Lösen.',
    'Hold Q and left-click to hook on. W/S to climb, A/D to swing. Re-hook four times for free while you are in the air. Space to let go.'],
  ['jetpack', 'Fauch-Jet', 'Hiss Jet',
    'Klick macht den Jet bereit. Starte mit Leertaste, W oder S. 15 Sekunden Schub. Beim Gleiten sparst du Sprit. Nach der Landung kannst du noch schießen.',
    'Click to ready the jet. Take off with Space, W or S. 15 seconds of thrust. Gliding saves fuel. You can still shoot after landing.'],
  ['plank', 'Kartonbrett', 'Cardboard Plank',
    'Klick und bau ein Brett in Blickrichtung. Hebst oder senkst du das Ziel, kippt es mit. Dein Zug geht weiter.',
    'Click to build a plank in the direction you are facing. Raise or lower your aim and it tilts too. Your turn continues.'],
  ['scratchDig', 'Kratztunnel', 'Scratch Tunnel',
    'Kratz dir einen Tunnel in die angepeilte Richtung und tauch dort auf, wo dich keiner erwartet. Dein Zug geht danach weiter.',
    'Scratch a tunnel in the direction you are aiming and pop up where nobody expects you. Your turn continues afterwards.'],
  ['skip', 'Zug auslassen', 'Skip Turn',
    'Lass diesen Zug aus und roll dich ein. Die anderen bomben sich ruhig ohne dich in Grund und Boden.',
    'Sit this turn out and curl up. The others can bomb each other into the ground without you.'],

  // CT.Arcade.toys in core/rules.js
  ['hoover', 'Saugmonster', 'Vacuum Monster',
    'Saugt Katzen und lose Teile an. Auch Teamkameraden können 14 LP verlieren und von der Karte fliegen.',
    'Sucks in cats and loose objects. Teammates can also lose 14 HP and fly off the map.'],
  ['mintMist', 'Katzenminzwolke', 'Catnip Cloud',
    'Hüll Rivalen in Minznebel und vernebel ihnen die Sinne. Ihre Steuerung läuft kurz verkehrt herum. Einmal pro Zug, danach darfst du noch angreifen.',
    'Shroud rivals in catnip mist and cloud their senses. Their controls are briefly reversed. Once per turn, and you can still attack afterwards.'],
  ['wool', 'Mega-Wollknäuel', 'Mega Yarn Ball',
    'Rollt bis zur Wand, zum Wasser oder zum Rand. Bergab wird es schneller und trifft jede gegnerische Katze einmal.',
    'Rolls until it reaches a wall, the water or the edge. It speeds up downhill and hits each enemy cat once.'],
  ['hideBox', 'Kartonfestung', 'Cardboard Fortress',
    'Fängt einmal Schaden ab. Rückstoß und Eis wirken weiter. Verbirgt Namen und LP, der Teamring bleibt.',
    'Absorbs damage once. Knockback and ice still work. Hides name and HP, but the team ring stays.'],
  ['dot', 'Jag den Punkt', 'Chase the Dot',
    'Setz den roten Punkt auf trockenen Boden. Neugierige Rivalen laufen darauf zu, auch über eine Kante.',
    'Place the red dot on dry ground. Curious rivals run toward it, even over an edge.'],
  ['life', 'Neuntes Leben', 'Ninth Life',
    'Ein Glücksbringer holt dich einmal aus dem Wasser zurück. Sag dem Tod, er soll noch kurz warten.',
    'A lucky charm brings you back from the water once. Tell Death to wait a little longer.'],
  ['flap', 'Katzenklappe', 'Cat Flap',
    'Verbinde deinen Standort mit einem zweiten Ort. Geh durch eine der beiden Klappen und wechsle blitzschnell die Seite.',
    'Link your position to a second spot. Walk through either flap and switch sides in a flash.'],
  ['bigPaw', 'Balkonpfote', 'Balcony Paw',
    'Ruf die riesige Pfote vom Nachbarbalkon. Sie tätschelt die Insel von oben, bis keiner mehr steht.',
    'Call the giant paw from the balcony next door. It pats the island from above until nobody is left standing.'],
  ['zoomies', 'Katzenraserei', 'Zoomies',
    'Renn schneller und spring viel höher, bis dein Zug vorbei ist. Wahnsinn auf vier Pfoten.',
    'Run faster and jump much higher until your turn is over. Madness on four paws.'],

  // CT.Arsenal.weapons in core/rules.js
  ['nova', 'Schnurrnova', 'Purrnova',
    'Nur aus Goldkisten. Markiere ein Ziel. Das schwarze Knäuel zieht Katzen an und explodiert. Auch deine!',
    'Only from Gold Crates. Mark a target. The black ball of yarn pulls in cats and explodes. Yours too!'],
  ['royalClaw', 'Königskralle', 'Royal Claw',
    'Nur aus Goldkisten. Markiere die Mitte der Schneise. Drei Prankenhiebe werfen Katzen hoch, der letzte schleudert sie in Blickrichtung davon.',
    'Only from Gold Crates. Mark the middle of its path. Three swipes juggle the cats, the last one flings them away in the direction you are facing.'],
  ['slugger', 'Baseballschläger', 'Baseball Bat',
    'Halt zum Aufladen gedrückt und lass los, um zuzuschlagen. Je länger du wartest, desto weiter fliegt die Katze.',
    'Hold to charge and release to swing. The longer you wait, the farther the cat flies.'],
  ['flamethrower', 'Flammenwerfer', 'Flamethrower',
    'Feuere einen kurzen Flammenstoß. Wer im Feuer bleibt, kassiert bis zu fünf Treffer. Deckung schützt.',
    'Fire a short burst of flame. Anyone who stays in the fire takes up to five hits. Cover protects.'],
  ['sniper', 'Präzisionsgewehr', 'Sniper Rifle',
    'Halte Q und zoome mit dem Mausrad (1–6×). Umschalt zum Feinzielen. Ein Schuss pro Zug, Deckung stoppt die Kugel.',
    'Hold Q and zoom with the mouse wheel (1–6×). Shift for fine aim. One shot per turn, cover stops the bullet.'],
  ['iceCannon', 'Eiskanone', 'Ice Cannon',
    'Ein Froststrahl bremst die Katze für vier Sekunden Bewegung. Im Stehen taut sie langsamer auf. Solange kann sie nicht springen.',
    'A frost beam slows the cat for four seconds of movement. It thaws more slowly while standing still. Until then it cannot jump.'],
  ['hound', 'Sprenghund', 'Bomb Hound',
    'Lass einen Hund mit Bombe los. Er hetzt zum nächsten Rivalen und bringt ihm ein letztes Geschenk.',
    'Unleash a dog with a bomb. It races to the nearest rival and delivers one last present.'],
  ['litter', 'Atomstreu', 'Atomic Litter',
    'Halte die Maustaste und wirf die Streu. Bis zu deinem nächsten Zug vergiftet die Zone jede Katze darin.',
    'Hold the mouse button and throw the litter. Until your next turn, the zone poisons every cat inside it.'],
  ['tsunami', 'Tsunami', 'Tsunami',
    'Löse eine Welle in Blickrichtung aus. Sie reißt auch eigene Katzen mit. Auf hohen Inseln bist du sicher.',
    'Trigger a wave in the direction you are facing. It sweeps your own cats along too. You are safe on high islands.'],
  ['meteorStorm', 'Armageddon', 'Armageddon',
    'Wähl ein Zielgebiet und lass einen Meteoritenhagel darauf niedergehen. Weltuntergang im Kleinformat.',
    'Choose a target area and let a hail of meteorites rain down on it. The apocalypse in miniature.'],
  ['trojan', 'Trojanische Katze', 'Trojan Cat',
    'Schick die Holzkatze los. Am Ende ihres Marschs wartet sie als Annäherungsmine bis zu deinem nächsten Zug.',
    'Send out the wooden cat. At the end of its march, it waits as a proximity mine until your next turn.'],
  ['chainTuna', 'Thunfisch-Kette', 'Tuna Chain',
    'Wirf den Thunfisch und er spuckt eine Kette explodierender Fische aus. Ein Festmahl der Zerstörung.',
    'Throw the tuna and it spits out a chain of exploding fish. A feast of destruction.'],
  ['deflector', 'Abwehrschild', 'Deflector Shield',
    'Lenkt ein anfliegendes Geschoss bis zu deinem nächsten Zug ab. Du darfst danach weiterspielen.',
    'Deflects one incoming projectile until your next turn. You can keep playing afterwards.'],
  ['thunder', 'Kettenblitz', 'Chain Lightning',
    'Markier ein Gebiet. Bis zu drei Katzen in der Nähe kriegen den Blitz ab, deine eigenen leider auch.',
    'Mark an area. Up to three cats nearby get struck by lightning, sadly including your own.'],
  ['magnet', 'Magnet', 'Magnet',
    'Klicke auf die Karte. Bis zum nächsten Zug zieht der Magnet gegnerische Raketen und Metallgeschosse an.',
    'Click the map. Until the next turn, the magnet attracts enemy rockets and metal projectiles.'],
  ['parachute', 'Fallschirm', 'Parachute',
    'Öffnet sich automatisch beim nächsten tiefen Fall und bremst dich bis zur Landung. Dein Zug geht weiter.',
    'Opens automatically on your next deep fall and slows you until you land. Your turn continues.'],
  ['kamikaze', 'Kamikatze', 'Kamikitty',
    'Rausch in Zielrichtung los und opfere dich beim Aufprall. Neun Leben sind eh überbewertet.',
    'Charge off in the direction you are aiming and sacrifice yourself on impact. Nine lives are overrated anyway.'],
  ['ufo', 'Schnurr-UFO', 'Purr UFO',
    'Markiere Katzen unter freiem Himmel. Das UFO beamt sie hoch, trägt sie in deine Blickrichtung und lässt sie fallen. Auch deine! Dächer schützen.',
    'Mark cats under the open sky. The UFO beams them up, carries them in the direction you are facing and drops them. Yours too! Roofs protect.'],
  ['disco', 'Discokugel', 'Disco Ball',
    'Markiere die Tanzfläche. Alle außer dir hüpfen dreimal in deine Blickrichtung, dann wirft sie der Bass nach außen. Die Musik geht durch Wände.',
    'Mark the dance floor. Everyone but you hops three times in the direction you are facing, then the bass flings them outward. Music goes through walls.'],
  ['luckyCat', 'Winkekatze', 'Lucky Cat',
    'Lass eine goldene Riesenkatze vom Himmel fallen. Sie stampft bis zu dreimal und bohrt sich dabei durch Dächer und Boden.',
    'Drop a giant golden cat from the sky. It stomps up to three times, drilling through roofs and ground.'],
  ['swap', 'Platztausch', 'Trading Places',
    'Klick direkt auf eine Katze und tausch mit ihr den Platz. Dein Zug geht weiter. Nur ein Tausch pro Zug.',
    'Click right on a cat and trade places with it. Your turn continues. Only one swap per turn.'],
  ['purrwave', 'Urschnurren', 'Primal Purr',
    'Wirf den Sturmumhang über und schnurr dich hoch. Die Schallwelle bohrt einen Tunnel und reißt alle mit. Der Rückstoß trifft dich selbst.',
    'Throw on the storm cape and purr yourself up. The sound wave drills a tunnel and sweeps everyone along. The recoil hits you too.'],
  ['mamaHam', 'Wellness-Schinken', 'Wellness Ham',
    'Mama fliegt auf dem Bügelbrett ein und wirft Schinken. Eigene Katzen werden satt, Rivalen kriegen ihn ins Gesicht. Ihr Hausschuh trifft immer.',
    'Mum flies in on her ironing board and throws ham. Your own cats get fed, rivals get it in the face. Her slipper never misses.'],
  ['midnight', 'Mitternachtsmaske', 'Midnight Mask',
    'Setz sie auf und weck den Mitternachtskater. Beim dritten Glockenschlag zerschmettert er das Ziel. Verliert der Träger 30 LP, sucht er ihn.',
    'Put it on and wake the Midnight Tom. On the third toll he smashes the target. If the wearer loses 30 HP, he comes for them instead.']
];

const table = entries => Object.freeze({__proto__: null, ...entries});
const names = table(Object.fromEntries(WEAPONS.map(([, german, english]) => [german, english])));
const namesById = table(Object.fromEntries(WEAPONS.map(([id, , english]) => [id, english])));
const HINTS = table(Object.fromEntries(WEAPONS.map(([, , , german, english]) => [german, english])));

const ROWS = table({
  'Schusswaffen': 'Guns', 'Bomben & Timer': 'Bombs & Timers', 'Lenkung & Jagd': 'Guided & Hunting',
  'Nahkampf': 'Melee', 'Fernangriffe': 'Long Range', 'Utility: Reise': 'Utility: Travel', 'Utility: Schutz': 'Utility: Defense'
});
const BOUNCES = table({flach: 'low', normal: 'normal', hoch: 'high'});
// lockReason() in Host.cjs: a word for the slot and a line for the card.
const SLOT_WORDS = table({'1 pro Zug': '1 per turn', 'Kiste': 'Crate', 'leer': 'empty', 'fehlt': 'missing'});
const REASONS = table({
  'Nur eine Utility pro Zug': 'Only one utility per turn',
  'Nur eine Minzwolke pro Zug': 'Only one Catnip Cloud per turn',
  'Nur ein Platztausch pro Zug': 'Only one swap per turn',
  'Aufgebraucht, kein Nachschub': 'Used up, no resupply',
  'In diesem Match nicht verfügbar': 'Not available in this match'
});
const CRATES = table({
  'Waffenkiste': 'Weapon Crate', 'Ausrüstung': 'Equipment', 'Epische Kiste': 'Epic Crate', 'Goldkiste': 'Gold Crate',
  'Glückskatzen-Kiste': 'Lucky Cat Crate'
});

const READY = ' bereit', READY_EN = ' ready';
const lookup = (map, text) => typeof text === 'string' ? map[text] : undefined;

// The same list if no entry changes, otherwise a copy that shares the unchanged ones.
function each(list, translate) {
  if (!Array.isArray(list)) return list;
  let out = list;
  for (let i = 0; i < list.length; i++) {
    const next = translate(list[i]);
    if (next === list[i]) continue;
    if (out === list) out = list.slice();
    out[i] = next;
  }
  return out;
}

// Host.cjs adds " bereit" to the name of a jet that waits for thrust.
function weapon(entry) {
  const text = entry?.name;
  if (typeof text !== 'string') return entry;
  const ready = text.endsWith(READY), english = lookup(names, ready ? text.slice(0, -READY.length) : text) ??
    lookup(namesById, entry.id);
  if (english === undefined || text === english || text === english + READY_EN) return entry;
  return {...entry, name: ready ? english + READY_EN : english};
}

function hint(text) {
  if (typeof text !== 'string') return text;
  const bounce = / Abprall mit H: (flach|normal|hoch)\.$/.exec(text);
  const german = bounce ? text.slice(0, bounce.index) : text, english = lookup(HINTS, german) ?? german;
  return bounce ? `${english} Bounce with H: ${BOUNCES[bounce[1]]}.` : english;
}

function slotWord(text) {
  if (typeof text !== 'string') return text;
  const round = /^Runde (\d+)$/.exec(text);
  return round ? `Round ${round[1]}` : lookup(SLOT_WORDS, text) ?? text;
}

function reason(text) {
  if (typeof text !== 'string') return text;
  const opens = /^Ab Runde (\d+) einsatzbereit$/.exec(text);
  if (opens) return `Available from round ${opens[1]}`;
  const supply = /^Nachschub: (.+?)(?: ab Runde (\d+))?$/.exec(text);
  if (supply) return `Resupply: ${lookup(CRATES, supply[1]) ?? supply[1]}${supply[2] ? ` from round ${supply[2]}` : ''}`;
  return lookup(REASONS, text) ?? text;
}

const hurt = text => typeof text === 'string' ? text.replace(/^bis /, 'up to ') : text;

function view(state) {
  const why = each(state?.why, slotWord);
  return why === state?.why ? state : {...state, why};
}

const FIELDS = [
  ['arsenal', list => each(list, weapon)],
  ['arsenalRows', list => each(list, name => lookup(ROWS, name) ?? name)],
  ['arsenalView', view],
  ['weaponHint', hint],
  ['weaponWhy', reason],
  ['weaponHurt', hurt]
];

module.exports = function (frame) {
  if (!frame || typeof frame !== 'object') return frame;
  let out = frame;
  for (const [key, translate] of FIELDS) {
    const before = frame[key], after = translate(before);
    if (after === before) continue;
    if (out === frame) out = {...frame};
    out[key] = after;
  }
  return out;
};
// German name -> English name, for all 56 weapons.
module.exports.names = names;
// Weapon id -> English name, for all 56 weapons.
module.exports.namesById = namesById;
