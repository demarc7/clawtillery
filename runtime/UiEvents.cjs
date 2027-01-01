'use strict';
/* English for the runtime messages of one finished frame: notice, billNote, bill, roundReport, turn.fail, net, error.
 * Called at the very last UI boundary and only for English. The input is never changed. Only objects whose text
 * changes are copied, and without any change the same frame comes back. Unknown text stays exactly as it is.
 * names: German weapon name -> English weapon name.
 *
 * ClawLobby.cpp recognises some room messages by their German text (LineCut, MissesConsent, IsAwaited, WithAdvice).
 * Those keep net.message and get the English line in net.messageText. Every other one is replaced in net.message. */

// Weapons named inside fixed sentences, for as long as names does not know them.
const WEAPONS={
  'Wollrakete':'Yarn Rocket','Pfotenhieb':'Paw Nudge','Fauch-Jet':'Hiss Jet','Wollseil':'Yarn Rope',
  'Balkonpfote':'Balcony Paw','Katzenklappe':'Cat Flap','Sonnenstrahl':'Sunbeam'
};

// ---- messages of the rules (core/sim.js, core/rules.js, Host.cjs). A function gets the words of this frame.
const NOTICES=new Map(Object.entries({
  // turns, tide and result
  'Alle raus. Unentschieden!':'Everyone is out. It’s a draw!',
  'Ab nächster Runde steigt das Wasser dreimal so schnell!':'From next round, the water rises three times as fast!',
  'Letzte trockene Runde. Danach steigt das Wasser!':'Last dry round. After this, the water rises!',
  'Hochwasser! Der Pegel steigt!':'Flood! The water is rising!',
  'Land unter! Auch die Badeenten gehen unter.':'All flooded! Even the rubber ducks are going under.',
  'Zeit abgelaufen!':'Time’s up!',
  'Zeit abgelaufen':'Time’s up',
  'Zeit vorbei':'Time’s up',
  'Letzte Runde vorbei':'Final round over',
  // goals of the modes
  'Die Truppe hat die Duchess besiegt!':'The crew defeated the Duchess!',
  'Alle sind baden gegangen!':'Everyone took a dip!',
  'Die Duchess kontert! Raus aus dem Ring.':'The Duchess strikes back! Get out of the ring.',
  'Baum umkämpft! Diesen Zug gibt es keinen Punkt.':'Tree contested! No point this turn.',
  'Der Kratzbaum gehört euch!':'The cat tree is yours!',
  'Baum erreicht!':'Tree reached!',
  'Baum verfehlt':'Missed the tree',
  'Ins Wasser gefallen!':'Fell in the water!',
  'Landung verpatzt!':'Botched the landing!',
  'Punkteziel erreicht!':'Score target reached!',
  'Punkteziel verfehlt':'Score target missed',
  'Volltreffer!':'Direct hit!',
  'Erwischt!':'Got one!',
  'Knapp daneben?':'Just missed?',
  // ammo, loot and gear
  'Keine Munition!':'Out of ammo!',
  'Nur eine Utility pro Zug.':'Only one utility per turn.',
  'Nur eine Minzwolke pro Zug.':'Only one mint cloud per turn.',
  'Nur ein Platztausch pro Zug.':'Only one swap per turn.',
  'Der Mitternachtskater ist schon wach.':'The Midnight Tom is already awake.',
  'Der Mitternachtskater erwacht. Noch drei Glockenschläge.':'The Midnight Tom awakens. Three tolls to go.',
  'Erster Glockenschlag. Noch zwei.':'First toll. Two to go.',
  'Zweiter Glockenschlag. Noch einer!':'Second toll. One to go!',
  'Die Maske ist zerbrochen. Jetzt sucht er den Träger!':'The mask is broken. Now he comes for the wearer!',
  'Mama ruft: Wellness-Schinken ist fertig!':'Mum calls: Wellness Ham is ready!',
  'Schon ausgerüstet.':'Already equipped.',
  'Bereits aktiv.':'Already active.',
  'Frische Beute · +1 s Rückzug':'Fresh loot · +1 s retreat',
  'Goldkiste zerstört!':'Gold crate destroyed!',
  'Kiste im Anflug · Leertaste überspringt':'Crate incoming · Space skips',
  'Kisten im Anflug · Leertaste überspringt':'Crates incoming · Space skips',
  'Kiste im Anflug':'Crate incoming',
  'Kisten im Anflug':'Crates incoming',
  'Falle! Schnell weg von der Kiste!':'It’s a trap! Get away from the crate!',
  'Schaden abgefangen!':'Damage blocked!',
  'Zwei Runden ohne Treffer. Teleporter nachgefüllt!':'Two rounds without a hit. Teleporters restocked!',
  // weapons in action
  'Wähle ein Ziel auf der Karte.':'Pick a target on the map.',
  'Setze zuerst den Laserpunkt auf der Karte.':'Place the laser dot on the map first.',
  'Hier ist kein Boden. Markiere Land oder eine Katze.':'No ground here. Mark land or a cat.',
  'Fische im Anflug!':'Incoming fish!',
  'Der Sonnenstrahl kommt …':({weapon})=>`Incoming ${weapon('Sonnenstrahl')} …`,
  'Saugroboter gestartet!':'Robot vacuum launched!',
  'SCHARF! Klick zum Zünden.':'ARMED! Click to detonate.',
  'Balkonpfote im Anflug! Raus aus dem Ring.':({weapon})=>`${weapon('Balkonpfote')} incoming! Get out of the ring.`,
  'Balkonpfote markiert. Einschlag im nächsten Zug!':({weapon})=>`${weapon('Balkonpfote')} marked. It strikes next turn!`,
  'Fauch-Jet bereit! Starte mit Leertaste, W oder S.':({weapon})=>`${weapon('Fauch-Jet')} ready! Take off with Space, W or S.`,
  'Fauch-Jet abgelegt.':({weapon})=>`${weapon('Fauch-Jet')} put away.`,
  'Schub verbraucht!':'Out of thrust!',
  'Das Wollseil ist gerissen!':({weapon})=>`The ${weapon('Wollseil')} snapped!`,
  'Das Seil hat keinen Halt gefunden.':'The rope found nothing to grip.',
  'Hier gibt es nichts zu kratzen.':'Nothing to scratch here.',
  'Zu hoch gezielt. Ziel tiefer oder auf eine Wand!':'Aimed too high. Aim lower or at a wall!',
  'Abprall flach · H ändert ihn':'Low bounce · H changes it',
  'Abprall normal · H ändert ihn':'Normal bounce · H changes it',
  'Abprall hoch · H ändert ihn':'High bounce · H changes it',
  // refused places
  'Festes Land wählen':'Pick solid ground',
  'Punkt auf trockenen Boden setzen':'Place the dot on dry ground',
  'Außerhalb des Baumrings zielen':'Aim outside the tree ring',
  'Zu nah am Kartenrand':'Too close to the map edge',
  'Zu nah am Wasser':'Too close to the water',
  'Kein Platz zum Landen':'No room to land',
  'Landepunkt besetzt':'Landing spot taken',
  'Eingang außerhalb des Baumrings setzen':'Place the entrance outside the tree ring',
  'Ausgang außerhalb des Baumrings wählen':'Pick an exit outside the tree ring',
  'Eingang nicht auf der Fähre setzen':'The entrance can’t go on the ferry',
  'Ausgang nicht auf der Fähre wählen':'The exit can’t go on the ferry',
  'Ausgang weiter weg setzen':'Place the exit farther away',
  'Ausgang zu nah am Wasser':'Exit too close to the water',
  'Ausgang blockiert':'Exit blocked',
  'Klick direkt auf eine Katze':'Click right on a cat',
  'Klappe offen! Geh kurz hinaus und wieder hinein.':'Flap open! Step out, then back in.',
  'Öffne die Katzenklappe außerhalb des äußeren Rings.':({weapon})=>`Open the ${weapon('Katzenklappe')} outside the outer ring.`,
  'Der Baum ist geschützt! Wähle einen Platz außerhalb des äußeren Rings.':'The tree is protected! Pick a spot outside the outer ring.',
  // why a shot of mission 1 failed, only in turn.fail
  'Der Schuss ist ins Wasser gefallen.':'The shot landed in the water.',
  'Zu wenig Kraft. Halte Feuern länger gedrückt.':'Not enough power. Hold fire longer.',
  'Zu nah! Deine Katze war im Explosionsradius.':'Too close! Your cat was in the blast radius.',
  'Doppelschaden aktiv!':'Double damage active!',
  'Dreifachschaden aktiv!':'Triple damage active!',
  'Der Wind hat den Schuss abgetrieben.':'The wind blew the shot off course.',
  // Killcam.cjs
  'Killcam an.':'Killcam on.',
  'Killcam aus. Wieder an: Tab, dann X.':'Killcam off. To turn it on again: Tab, then X.',
  'Noch keine Killcam gespeichert.':'No killcam saved yet.',
  'Diese Killcam lässt sich nicht öffnen.':'This killcam can’t be opened.',
  'Killcam wird gespeichert …':'Saving killcam …',
  'Killcam gespeichert! Ansehen: Tab, dann R.':'Killcam saved! To watch it: Tab, then R.',
  'Killcam konnte nicht gespeichert werden.':'The killcam couldn’t be saved.'
}));
const CALLBACKS={
  'Heut gehst du baden, Schatzerl.':'You’re taking a dip today, sweetheart.',
  'Die Rechnung von vorher is no offen.':'We still have a score to settle.'
};
// Names may hold any character, so every pattern is anchored at both ends and a name is passed on untouched.
const NOTICE_RULES=[
  [/^(.+) findet (Doppel|Dreifach)schaden$/s,(_,who,much)=>`${who} finds ${much==='Doppel'?'double':'triple'} damage`],
  [/^(.+) findet (?:\+(\d+) LP|(.+?))( · Goldwaffe im Arsenal!)?$/s,({weapon},who,heal,item,gold)=>
    `${who} finds ${heal?`+${heal} HP`:weapon(item)}${gold?' · Gold weapon in your arsenal!':''}`],
  [/^(.+) sammelt eine Kiste ein\.$/s,(_,who)=>`${who} picks up a crate.`],
  [/^(.+) gibt es ab Runde (\d+)\.$/s,({weapon},item,round)=>`${weapon(item)} unlocks in round ${round}.`],
  [/^(.+) steht im Weg\.$/s,({cat},who)=>`${cat(who)} is in the way.`],
  [/^(.+) gewinnt!(?: · Flutwertung nach (Katzen|LP))?$/s,(_,who,by)=>
    `${who} wins!${by?` · Tide scored by ${by==='LP'?'HP':'cats'}`:''}`],
  [/^(.+) gräbt wie verrückt!$/s,(_,who)=>`${who} is digging like crazy!`],
  [/^(.+) macht ein Nickerchen\. Zzz…$/s,(_,who)=>`${who} is taking a nap. Zzz…`],
  [/^(.+) hält bis zum ersten eigenen Zug durch!$/s,(_,who)=>`${who} hangs on until their first turn!`],
  [/^(.+) wurde vor dem ersten Zug gerettet!$/s,(_,who)=>`${who} was rescued before the first turn!`],
  [/^(.+) ist zurück an Land!$/s,(_,who)=>`${who} is back on land!`],
  [/^(.+) · Mir is fad\. Immer des Gleiche!$/s,(_,who)=>`${who} · I’m bored. Always the same!`],
  [/^Sitzplatz für (.+)!$/s,({team},who)=>`${team(who)} holds the perch!`],
  [/^Fisch (\d+) von (\d+)! Fauch-Jet aufgetankt\.$/,({weapon},n,all)=>`Fish ${n} of ${all}! ${weapon('Fauch-Jet')} refueled.`],
  [/^Letzte Chance! 1 LP pro Katze · Flutpause bis Runde (\d+)$/,(_,round)=>
    `Last chance! 1 HP per cat · Tide paused until round ${round}`],
  // Killcam.cjs
  [/^Killcam: (?:(\d+) Schaden)?(?:, )?(?:(\d+) K\. o\.)?(?:, )?(weiter Flug|Fernschuss|Kettenreaktion)? · S speichern · X aus · Leertaste weiter$/,(_,damage,kos,what)=>
    `Killcam: ${[damage&&damage+' damage',kos&&kos+' KO',{'weiter Flug':'long flight','Fernschuss':'long shot','Kettenreaktion':'chain reaction'}[what]].filter(Boolean).join(', ')} · S save · X off · Space continue`],
  [/^Gespeicherte Killcam (\d+) von (\d+) · Pfeile blättern · Leertaste zurück$/,(_,n,all)=>`Saved killcam ${n} of ${all} · Arrows browse · Space back`],
  // Host.cjs filters these four today. They are here so that no message of the rules is missing.
  [/^(.+), du bist dran!$/s,(_,who)=>`${who}, you’re up!`],
  [/^(.+) an (.+) · (Heut gehst du baden, Schatzerl\.|Die Rechnung von vorher is no offen\.)$/s,(_,who,to,line)=>
    `${who} to ${to} · ${CALLBACKS[line]}`],
  [/^(.+) serviert (.+) ein K\. o\. per Bierkrug!$/s,(_,who,whom)=>`${who} serves ${whom} a beer mug KO!`],
  [/^(.+) hat alle neun Leben verbraucht\.$/s,(_,who)=>`${who} has used up all nine lives.`],
  [/^(Flut · )?(.+) ist baden gegangen\.$/s,(_,tide,who)=>`${tide?'Tide · ':''}${who} took a dip.`],
  // The attack that runs and whom it cost how much, see deedLine in Host.cjs.
  [/^([^·]+?)((?: · (?:[^·]+ (?:K\.o\.|−\d+)|\+\d+))*)$/s,({weapon},item,hits)=>weapon(item)+hits.replace(/K\.o\./g,'KO')]
];

// ---- the tab of the Harbor Pub (BILL_LINES and billView in Host.cjs)
const TAB_RULES=[
  [/^(.+) schuldet (\d+) LP zum nächsten Zugende\. „Zusammen oder getrennt\?“$/s,({cat},who,hp)=>
    `${cat(who)} owes ${hp} HP at the end of their next turn. “Together or separate?”`],
  [/^(.+) übernimmt (\d+) LP Zeche\. „Na gut, zahlt halt wer anderer\.“$/s,({cat},who,hp)=>
    `${cat(who)} takes over the ${hp} HP tab. “Fine, someone else pays, then.”`],
  [/^(.+) zahlt mit den letzten (\d+) LP\. „Sperrstunde!“$/s,({cat},who,hp)=>
    `${cat(who)} pays with their last ${hp} HP. “Closing time!”`],
  [/^(.+) zahlt (\d+) LP Zeche\. „Stimmt so, danke!“$/s,({cat},who,hp)=>
    `${cat(who)} pays the ${hp} HP tab. “Keep the change, thanks!”`],
  [/^(.+) ist raus, die Zeche ist erledigt\. „Geht aufs Haus\.“$/s,({cat},who)=>
    `${cat(who)} is out, the tab is settled. “On the house.”`]
];
const TAB_STATE=new Map(Object.entries({
  'Fällig nach dem nächsten Zug':'Due after the next turn',
  'Fällig nach diesem Zug':'Due after this turn',
  'Der Bierdeckel rutscht noch':'The beer mat is still sliding',
  'Ohne Pfotenhieb keine Weitergabe':({weapon})=>`Can’t pass it without ${weapon('Pfotenhieb')}`,
  'Jetzt per Pfotenhieb oder Bierdeckel':({weapon})=>`Pass it now: ${weapon('Pfotenhieb')} or beer mat`,
  'Nächster Teamzug · Pfote oder Deckel':'Next team turn · paw or beer mat',
  'Keine Weitergabe mehr':'No more passing'
}));
const TAB_STATE_RULES=[[/^Fällig nach (\d+) weiteren Zügen$/,(_,n)=>`Due after ${n} more turns`]];

// ---- the line on the result screen (Recap in Match.cjs): [draw] [verdict or loss with its cause] [receipt]
// "St. " belongs to the only weapon with a full stop in its name.
const REPORT=new RegExp('^(?<draw>Remis\\. )?(?:'+[
  'Flutwertung · (?<most>[\\d.]+) zu (?<least>[\\d.]+) (?<unit>Katzen|LP)\\.',
  'Die Flut erwischt (?<caught>.+?)\\.',
  '(?<nobody>Alle Teams ausgeschieden\\.)',
  '(?<who>.+?) (?<fate>geht baden|verliert die letzten LP|ist raus)\\.'+
    '(?: (?:(?<by>Waffe|Schuss) · (?<item>(?:St\\. )?.+?)|(?<cause>Ursache · Sturz|Kettenreaktion(?: · Krügerl)?))\\.)?'
].join('|')+')?(?: ?(?<passes>\\d+)× weitergereicht\\.)?'+
  '(?: ?(?:(?<cleared>Zeche erloschen\\.)(?<unpaid> Keine Zahlung\\.)?|(?<payer>.+?) zahlt (?<paid>\\d+) LP\\.))?$','s');
const FATES={'geht baden':'takes a dip','verliert die letzten LP':'loses their last HP','ist raus':'is out'};
const CAUSES={'Ursache · Sturz':'Cause · Fall','Kettenreaktion':'Chain reaction','Kettenreaktion · Krügerl':'Chain reaction · Beer mug'};
function report(text,{weapon,cat}) {
  const g=typeof text==='string'?REPORT.exec(text)?.groups:null;
  if(!g)return text;
  const parts=[];
  if(g.draw)parts.push('Draw.');
  if(g.unit)parts.push(`Tide score · ${g.most} to ${g.least} ${g.unit==='LP'?'HP':'cats'}.`);
  if(g.caught)parts.push(`The tide catches ${cat(g.caught)}.`);
  if(g.nobody)parts.push('All teams eliminated.');
  if(g.who)parts.push(`${cat(g.who)} ${FATES[g.fate]}.`);
  if(g.by)parts.push(`${g.by==='Waffe'?'Weapon':'Shot'} · ${weapon(g.item)}.`);
  if(g.cause)parts.push(CAUSES[g.cause]+'.');
  if(g.passes)parts.push(`Passed on ${g.passes}×.`);
  if(g.cleared)parts.push('Tab cleared.'+(g.unpaid?' No payment.':''));
  if(g.payer)parts.push(`${cat(g.payer)} pays ${g.paid} HP.`);
  return parts.join(' ');
}

// ---- local errors (Host.cjs) and the update check (CheckUpdate.cjs)
const SYSTEM=new Map(Object.entries({
  'Fehler in der lokalen Spielverbindung.':'Error in the local game connection.',
  'Windows verweigert den Schreibzugriff. Bitte Ordnerrechte und Virenschutz prüfen.':'Windows is denying write access. Please check folder permissions and antivirus.',
  'Das Laufwerk ist voll.':'The drive is full.',
  'Ein anderes Programm sperrt eine Spieldatei.':'Another program is locking a game file.',
  'Das Laufwerk meldet einen Lese- oder Schreibfehler.':'The drive reports a read or write error.',
  'Eine Datei ist unvollständig oder beschädigt.':'A file is incomplete or damaged.',
  'Die installierte Version lässt sich nicht prüfen. Bitte einmalig die vollständige ZIP in einen neuen Ordner entpacken.':'The installed version can’t be verified. Please unpack the full ZIP into a new folder once.',
  'Diese Version ist bereits installiert.':'This version is already installed.',
  'Das Paket ist älter als die installierte Version.':'The package is older than the installed version.',
  'Diese Anfrage kennt der Prüfer nicht.':'The checker doesn’t know this request.',
  'Die vorbereitete Kopie ist nicht mehr vollständig. Bitte das Update neu vorbereiten.':'The prepared copy is no longer complete. Please prepare the update again.',
  'Clawtillery liegt direkt auf dem Laufwerk. Bitte das Spiel zuerst in einen eigenen Ordner verschieben.':'Clawtillery sits directly on the drive. Please move the game into its own folder first.',
  'Die Signatur des Pakets ist ungültig. Bitte Clawtillery-Win64.zip erneut laden.':'The package signature is invalid. Please download Clawtillery-Win64.zip again.'
}));
const SYSTEM_RULES=[
  [/^Unbekannte Mission: (.*)$/s,(_,id)=>`Unknown mission: ${id}`],
  [/^Zu wenig Platz (neben dem Spielordner|im Windows-Ordner Temp)\. Nötig sind (\d+) MB, frei sind (\d+) MB\.$/,(_,where,need,free)=>
    `Not enough space ${where==='neben dem Spielordner'?'next to the game folder':'in the Windows Temp folder'}. ${need} MB needed, ${free} MB free.`]
];

// ---- the update a guest gets from the host (Release.cjs)
const UPDATE_CAUSES=new Map(Object.entries({
  'Die Verbindung zum Gastgeber wurde unterbrochen.':'The connection to the host was interrupted.',
  'Das Angebot ist abgelaufen.':'The offer has expired.',
  'Das Laufwerk antwortet seit 90 Sekunden nicht.':'The drive hasn’t responded for 90 seconds.',
  'Seit 90 Sekunden kommen keine Daten vom Gastgeber.':'No data from the host for 90 seconds.',
  'Aus dem Spielordner läuft noch ein weiteres Spiel oder ein Hilfsprogramm.':'Another game or helper is still running from the game folder.',
  'Ein anderes Programm hält den Spielordner offen. Bitte offene Fenster daraus schließen.':'Another program has the game folder open. Please close any windows using it.',
  'Windows konnte das Ende des Spiels nicht bestätigen. Schließe alle Spielfenster und versuche es erneut.':'Windows couldn’t confirm that the game has closed. Close all game windows and try again.',
  'Das Spiel wurde nicht rechtzeitig geschlossen.':'The game wasn’t closed in time.'
}));
const UPDATE=new Map(Object.entries({
  'Prüfe die signierte Version und lokale Dateien …':'Checking the signed version and local files …',
  'Eine neuere Spielversion ist verfügbar.':'A newer game version is available.',
  'Fehlende Daten werden kopiert und geprüft …':'Copying and checking missing data …',
  'Alle Dateien geprüft. Einstellungen bleiben erhalten.':'All files checked. Your settings are kept.',
  'Spiel wird neu gestartet. Auf langsamen Laufwerken dauert das etwas. Danach erneut beitreten.':'Restarting the game. This takes a while on slow drives. Join again afterwards.'
}));
// Release.cjs hands the cause of a failed attempt on with 97 characters at most.
function cause(text,words) {
  const whole=text.length===97?[...UPDATE_CAUSES.keys()].find(key=>key.startsWith(text))??text:text;
  const english=say(whole,UPDATE_CAUSES,[],words);
  return english===whole?say(text,SYSTEM,SYSTEM_RULES,words):english;
}
const UPDATE_RULES=[
  [/^Prüfe die signierte Version und lokale Dateien … (\d+) %$/,(_,done)=>`Checking the signed version and local files … ${done} %`],
  [/^Unveränderte Dateien werden kopiert … (\d+) %$/,(_,done)=>`Copying unchanged files … ${done} %`],
  [/^Alle Dateien werden vor der Installation geprüft … (\d+) %$/,(_,done)=>`Checking all files before installing … ${done} %`],
  [/^Letzter Versuch: (.+) Eine neuere Spielversion ist verfügbar\.$/s,(words,why)=>`Last attempt: ${cause(why,words)} A newer game version is available.`],
  [/^(.+) Die bisherige Version bleibt erhalten\. Bitte erneut beitreten\.$/s,(words,why)=>`${cause(why,words)} Your current version is kept. Please join again.`]
];

// ---- the online room (Room.cjs, Online.cjs). TakeNet() in ClawLobby.cpp cuts every message after 160 characters.
const ROOM=new Map(Object.entries({
  'Das Online-Spiel wurde wegen eines internen Fehlers beendet.':'The online game ended because of an internal error.',
  'Karte oder Regelwerk ist unbekannt.':'Unknown map or rule set.',
  'Der Internetzugang konnte nicht geöffnet werden. Bitte Tailscale und Funnel prüfen.':'Internet access could not be opened. Please check Tailscale and Funnel.',
  'Der Internetzugang des Raums wurde beendet.':'The room’s internet access was closed.',
  'Die Partie war zu lange unterbrochen.':'The match was interrupted for too long.',
  'Spieldaten sind verloren gegangen. Die Partie kann nicht fortgesetzt werden.':'Game data was lost. The match can’t continue.',
  'Online-Spiel beendet.':'Online game ended.',
  'Alle Plätze sind belegt oder reserviert. Neuer Versuch läuft …':'All seats are taken or reserved. Retrying …',
  'Die Partie läuft bereits. Zurück kann nur, wer das Spiel nicht beendet hat.':'The match is already running. Only players who haven’t closed the game can return.',
  'Die Partie wurde wegen eines Verbindungs- oder Spielfehlers beendet.':'The match ended because of a connection or game error.',
  'Ein Mitspieler musste wegen eines Spielfehlers abbrechen.':'A player had to quit because of a game error.',
  'Die Zeit für die Revanche ist abgelaufen. Der Raum ist geschlossen.':'Time for the rematch has run out. The room is closed.',
  // help for the host
  'Tailscale ist offline. Bitte Verbindung und Anmeldung prüfen.':'Tailscale is offline. Please check your connection and sign-in.',
  'Bitte MagicDNS für den Spielrechner prüfen.':'Please check MagicDNS for the PC running the game.',
  'Tailscale ist nicht installiert. Bitte Tailscale installieren und erneut versuchen.':'Tailscale isn’t installed. Please install Tailscale and try again.',
  'Der vorherige Raum wird noch geschlossen. Bitte gleich erneut prüfen.':'The previous room is still closing. Please check again in a moment.',
  'Tailscale ist nicht verbunden. Bitte in der Taskleiste verbinden und erneut versuchen.':'Tailscale isn’t connected. Please connect it from the taskbar and try again.',
  'Eine andere Tailscale-Freigabe ist bereits aktiv und bleibt unverändert. Bitte zuerst dort beenden.':'Another Tailscale share is already active and stays unchanged. Please stop it there first.',
  'Auf diesem Computer läuft bereits ein Online-Spiel.':'An online game is already running on this computer.',
  'Der Schutzhelfer kann hier nicht unabhängig laufen. Starte das Spiel direkt im Windows-Explorer.':'The protection helper can’t run independently here. Start the game directly from Windows Explorer.',
  'Die Schutzprüfung für den Internetzugang ist fehlgeschlagen. Bitte erneut versuchen.':'The protection check for internet access failed. Please try again.',
  'Funnel muss für Port 8443 freigegeben sein.':'Funnel must be allowed for port 8443.',
  'Der öffentliche Raum ist noch nicht erreichbar. Bitte erneut versuchen.':'The public room can’t be reached yet. Please try again.',
  'Bitte in der Tailscale-Verwaltung prüfen, ob HTTPS und Funnel freigeschaltet sind.':'Please check in the Tailscale admin console that HTTPS and Funnel are enabled.',
  // opening and lobby
  'Der Raum ist noch nicht im DNS sichtbar. Neuer Versuch läuft …':'The room isn’t visible in DNS yet. Retrying …',
  'Der Online-Raum wird geöffnet …':'Opening the online room …',
  'Verbindung zum Gastgeber wird aufgebaut …':'Connecting to the host …',
  'Die Partie wurde abgebrochen. Weiter mit der übrigen Gruppe? F5 sagt zu, F10 verlässt den Raum.':'The match was aborted. Carry on with the remaining group? F5 accepts, F10 leaves the room.',
  'Der Gastgeber schlägt eine Revanche vor. F5 sagt zu, F10 verlässt den Raum.':'The host suggests a rematch. F5 accepts, F10 leaves the room.',
  'Die Plätze wurden neu verteilt. F5 sagt zu, F10 verlässt den Raum.':'The seats were reassigned. F5 accepts, F10 leaves the room.',
  'Warte auf den Start durch den Gastgeber …':'Waiting for the host to start …',
  'Alle sind da. Enter startet die Partie.':'Everyone is here. Enter starts the match.',
  'Partie abgebrochen. Ihr könnt mit der übrigen Gruppe neu starten.':'Match aborted. You can restart with the remaining group.',
  'Einladung mit F9 kopieren und verschicken.':'Copy the invitation with F9 and send it.',
  // update while joining
  'Das Update ist ungültig oder nicht signiert. Die bisherige Version bleibt erhalten.':'The update is invalid or unsigned. Your current version is kept.',
  'Der Gastgeber hat eine ältere Version. Bitte zuerst beim Gastgeber aktualisieren.':'The host has an older version. Please update the host first.',
  // end of a match, Online.cjs
  'Die Online-Partie wurde durch einen Fehler beendet.':'The online match ended because of an error.',
  'Die Verbindung hat Spielzüge verloren. Bitte startet eine neue Partie.':'The connection lost some moves. Please start a new match.',
  'Dieser Rechner kommt mit der Partie nicht mehr mit.':'This computer can’t keep up with the match.',
  'Die Partie ist auf den Rechnern auseinandergelaufen. Bitte startet eine neue Partie.':'The match is out of sync between the computers. Please start a new match.'
}));
const ROOM_RULES=[
  [/^(Partie abgebrochen\. )?(.+) ist getrennt\. Der Platz bleibt noch (\d+) s reserviert\.$/s,(_,aborted,who,s)=>
    `${aborted?'Match aborted. ':''}${who} is disconnected. The seat stays reserved for ${s} s.`],
  [/^(.+) antwortet gerade nicht …$/s,(_,who)=>`${who} isn’t responding right now …`],
  [/^(Ein Gast wurde abgewiesen\. )?Die Spielversionen passen nicht zusammen \(hier (\S+), dort (\S+)\)\. Bitte alle dasselbe Spielpaket verwenden\.$/,(_,guest,here,there)=>
    `${guest?'A guest was turned away. ':''}The game versions don’t match (here ${here}, there ${there==='unbekannt'?'unknown':there}). Everyone must use the same game package.`]
];
// Messages that ClawLobby.cpp compares with German text.
const ROOM_KEYS=new Map(Object.entries({
  'Der Raum ist bereits voll.':'The room is already full.',
  'Die Einladung ist ungültig oder abgelaufen.':'The invitation is invalid or has expired.',
  'Die Partie läuft bereits.':'The match is already running.',
  'Die Spielversionen passen nicht zusammen.':'The game versions don’t match.',
  'Der Raum ist nicht erreichbar.':'The room can’t be reached.',
  'DNS findet den Raum noch nicht. Bitte später erneut beitreten.':'DNS can’t find the room yet. Please try joining again later.',
  'Schutz nicht bestätigt. Bitte Shields Up in Tailscale prüfen.':'Protection not confirmed. Please check Shields Up in Tailscale.',
  'Der Gastgeber hat das Spiel beendet.':'The host ended the game.',
  'Ein Mitspieler hat die Partie verlassen.':'A player left the match.',
  'Die Lobby war zu lange offen und wurde geschlossen.':'The lobby was open for too long and has been closed.',
  'Die Verbindung zum Gastgeber ist abgebrochen.':'The connection to the host was lost.'
}));
const ROOM_KEY_RULES=[
  [/^Verbindung unterbrochen\. Nach (\d+) s kann ein anderer Gast deinen Platz übernehmen\. Verbindungsversuche noch (\d+) s\.$/,(_,seat,retry)=>
    `Connection interrupted. After ${seat} s another guest can take your seat. Retrying for another ${retry} s.`],
  [/^Verbindung unterbrochen\. Neuer Versuch läuft …(?: Noch (\d+) s\.)?$/,(_,s)=>
    `Connection interrupted. Retrying …${s?` ${s} s left.`:''}`],
  [/^Warte auf die Zusage von (.+) …$/s,(_,who)=>`Waiting for ${who} to accept …`],
  [/^Warte auf (.+) … Noch (\d+) s\.$/s,({player},who,s)=>`Waiting for ${player(who)} … ${s} s left.`],
  [/^(.+) hat das Spiel verlassen\.$/s,(_,who)=>`${who} left the game.`],
  [/^(.+) ist nicht zurückgekehrt\.$/s,(_,who)=>`${who} didn’t return.`]
];

// ---- lookup
function say(text,fixed,rules,words) {
  if(typeof text!=='string'||!text)return text;
  const found=fixed?.get(text);
  if(found!==undefined)return typeof found==='function'?found(words):found;
  for(const [pattern,render] of rules){
    const match=pattern.exec(text);
    if(match)return render(words,...match.slice(1));
  }
  return text;
}
// The same object if nothing changes, otherwise a copy with this one field replaced.
function field(object,key,translate) {
  if(!object||typeof object!=='object')return object;
  const before=object[key],after=translate(before);
  return after===before?object:{...object,[key]:after};
}
function room(net,words) {
  if(!net||typeof net!=='object')return net;
  const {message}=net,keyed=say(message,ROOM_KEYS,ROOM_KEY_RULES,words);
  if(keyed!==message)return {...net,messageText:keyed};
  return field(net,'message',text=>{
    for(const [fixed,rules] of [[ROOM,ROOM_RULES],[UPDATE,UPDATE_RULES],[SYSTEM,SYSTEM_RULES]]) {
      const english=say(text,fixed,rules,words);
      if(english!==text)return english;
    }
    return text;
  });
}

// teams: display names of the built-in teams by their name in the rules.
module.exports=function(frame,names={},teams={}) {
  if(!frame||typeof frame!=='object')return frame;
  const known=(list,name)=>Array.isArray(list)&&list.includes(name);
  const words={
    weapon:name=>names&&Object.hasOwn(names,name)&&typeof names[name]==='string'?names[name]:
      Object.hasOwn(WEAPONS,name)?WEAPONS[name]:name,
    // The rules say "Eine Katze" for a cat they do not name. A cat that is really called that keeps its name.
    cat:name=>name==='Eine Katze'&&!(Array.isArray(frame.cats)&&frame.cats.some(c=>c?.name===name))?'A cat':name,
    team:name=>teams&&Object.hasOwn(teams,name)?teams[name]:name,
    // The same for "Mitspieler" while the room does not know whom it waits for.
    player:name=>name==='Mitspieler'&&!known(frame.net?.names,name)?'other players':name
  };
  const notice=text=>say(text,NOTICES,NOTICE_RULES,words),state=text=>say(text,TAB_STATE,TAB_STATE_RULES,words);
  let out=frame;
  const put=(key,value)=>{
    if(value===frame[key])return;
    if(out===frame)out={...frame};
    out[key]=value;
  };
  put('notice',notice(frame.notice));
  put('billNote',field(frame.billNote,'text',text=>say(text,null,TAB_RULES,words)));
  put('bill',field(field(frame.bill,'due',state),'tip',state));
  put('roundReport',report(frame.roundReport,words));
  put('turn',field(frame.turn,'fail',fail=>field(fail,'text',notice)));
  put('net',room(frame.net,words));
  put('error',say(frame.error,SYSTEM,SYSTEM_RULES,words));
  return out;
};
