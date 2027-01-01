'use strict';
const fs=require('node:fs'),path=require('node:path');
const test=require('node:test'),assert=require('node:assert/strict');
const translate=require('../runtime/UiEvents.cjs');

const NAMES={'Wollrakete':'Yarn Rocket','Pfotenhieb':'Paw Nudge','St. Schnurrs Glocke':'St. Purr’s Bell',
  'Schnurrnova':'Purr Nova','Fauch-Jet':'Test Jet'};
const GERMAN=/[äöüÄÖÜß„]|\b(?:Bitte|nicht|Der|Das|Ein|Eine|Zug|Runde|Katze|Katzen|LP|wird|ist|und|Partie|Raum|Zeche)\b/;
const freeze=value=>{
  if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}
  return value;
};
const notice=(text,rest={},names=NAMES)=>translate(freeze({...rest,notice:text}),names).notice;
const net=(message,rest={})=>translate(freeze({net:{state:'lobby',...rest,message}}),NAMES).net;

test('empty, partial and foreign frames come back as they are',()=>{
  for(const frame of [{},{net:null},{turn:null,bill:null,billNote:null},{notice:'',roundReport:'',error:''},
    {notice:7,roundReport:7,error:7,net:{message:7},bill:{due:7},billNote:{},turn:{fail:{}}},
    {notice:'Something else',roundReport:'Something else',error:'Unknown level: moon',net:{message:'Hello'}}]){
    freeze(frame);
    assert.equal(translate(frame),frame);
    assert.equal(translate(frame,null),frame);
  }
  assert.equal(translate(undefined),undefined);
  assert.equal(translate(null),null);
});

test('only changed objects are copied, everything else keeps its identity',()=>{
  const frame=freeze({cats:[{id:1,name:'Runde'}],teams:[{name:'Rot'}],turn:{phase:'aim',tideVerdict:'Katzen'},
    chapter:{hint:'Keine Munition!'},voiceText:'Keine Munition!',notice:'Keine Munition!',bill:{owner:1,turns:3,due:'x',tip:'y'}});
  const out=translate(frame,NAMES);
  assert.notEqual(out,frame);
  assert.equal(frame.notice,'Keine Munition!');
  assert.deepEqual(out,{...frame,notice:'Out of ammo!'});
  for(const key of ['cats','teams','turn','chapter','bill'])assert.equal(out[key],frame[key]);
  assert.deepEqual(Object.keys(out),Object.keys(frame));
});

const FIXED=['Alle raus. Unentschieden!','Ab nächster Runde steigt das Wasser dreimal so schnell!',
  'Letzte trockene Runde. Danach steigt das Wasser!','Hochwasser! Der Pegel steigt!','Land unter! Auch die Badeenten gehen unter.',
  'Zeit abgelaufen!','Zeit abgelaufen','Zeit vorbei','Letzte Runde vorbei','Die Truppe hat die Duchess besiegt!',
  'Alle sind baden gegangen!','Die Duchess kontert! Raus aus dem Ring.','Baum umkämpft! Diesen Zug gibt es keinen Punkt.',
  'Der Kratzbaum gehört euch!','Baum erreicht!','Baum verfehlt','Ins Wasser gefallen!','Landung verpatzt!',
  'Punkteziel erreicht!','Punkteziel verfehlt','Volltreffer!','Erwischt!','Knapp daneben?','Keine Munition!',
  'Nur eine Utility pro Zug.','Nur eine Minzwolke pro Zug.','Nur ein Platztausch pro Zug.','Der Mitternachtskater ist schon wach.','Der Mitternachtskater erwacht. Noch drei Glockenschläge.','Erster Glockenschlag. Noch zwei.','Zweiter Glockenschlag. Noch einer!','Die Maske ist zerbrochen. Jetzt sucht er den Träger!','Mama ruft: Wellness-Schinken ist fertig!','Schon ausgerüstet.','Bereits aktiv.','Frische Beute · +1 s Rückzug','Goldkiste zerstört!',
  'Falle! Schnell weg von der Kiste!','Schaden abgefangen!','Zwei Runden ohne Treffer. Teleporter nachgefüllt!',
  'Wähle ein Ziel auf der Karte.','Setze zuerst den Laserpunkt auf der Karte.',
  'Hier ist kein Boden. Markiere Land oder eine Katze.','Fische im Anflug!','Der Sonnenstrahl kommt …','Saugroboter gestartet!',
  'SCHARF! Klick zum Zünden.','Balkonpfote im Anflug! Raus aus dem Ring.','Balkonpfote markiert. Einschlag im nächsten Zug!',
  'Fauch-Jet bereit! Starte mit Leertaste, W oder S.','Fauch-Jet abgelegt.','Schub verbraucht!','Das Wollseil ist gerissen!',
  'Das Seil hat keinen Halt gefunden.','Hier gibt es nichts zu kratzen.','Zu hoch gezielt. Ziel tiefer oder auf eine Wand!','Abprall flach · H ändert ihn',
  'Abprall normal · H ändert ihn','Abprall hoch · H ändert ihn','Festes Land wählen','Punkt auf trockenen Boden setzen',
  'Außerhalb des Baumrings zielen','Zu nah am Kartenrand','Zu nah am Wasser','Kein Platz zum Landen','Landepunkt besetzt',
  'Eingang außerhalb des Baumrings setzen','Ausgang außerhalb des Baumrings wählen','Eingang nicht auf der Fähre setzen',
  'Ausgang nicht auf der Fähre wählen','Ausgang weiter weg setzen','Ausgang zu nah am Wasser','Ausgang blockiert','Klick direkt auf eine Katze',
  'Klappe offen! Geh kurz hinaus und wieder hinein.','Öffne die Katzenklappe außerhalb des äußeren Rings.',
  'Der Baum ist geschützt! Wähle einen Platz außerhalb des äußeren Rings.','Der Schuss ist ins Wasser gefallen.',
  'Zu wenig Kraft. Halte Feuern länger gedrückt.','Zu nah! Deine Katze war im Explosionsradius.',
  'Der Wind hat den Schuss abgetrieben.'];
test('every fixed message of the rules is translated, as notice and as failed attempt',()=>{
  for(const text of FIXED){
    const english=notice(text);
    assert.notEqual(english,text);
    assert.doesNotMatch(english,GERMAN,text);
    const frame=freeze({turn:{catId:4,phase:'aim',fail:{text,at:12.5,catId:4}}});
    assert.deepEqual(translate(frame,NAMES),{turn:{catId:4,phase:'aim',fail:{text:english,at:12.5,catId:4}}});
  }
});

test('messages with names, numbers and weapons',()=>{
  for(const [german,english] of [
    ['Mimi findet Wollrakete','Mimi finds Yarn Rocket'],
    ['Mimi findet +25 LP','Mimi finds +25 HP'],
    ['Mimi findet Schnurrnova · Goldwaffe im Arsenal!','Mimi finds Purr Nova · Gold weapon in your arsenal!'],
    ['Wer findet was findet Wollrakete','Wer findet was finds Yarn Rocket'],
    ['St. Schnurrs Glocke gibt es ab Runde 2.','St. Purr’s Bell unlocks in round 2.'],
    ['Mimi steht im Weg.','Mimi is in the way.'],
    ['Die Zeche gewinnt!','Die Zeche wins!'],
    ['Rot gewinnt! · Flutwertung nach Katzen','Rot wins! · Tide scored by cats'],
    ['Rot gewinnt! · Flutwertung nach LP','Rot wins! · Tide scored by HP'],
    ['Mimi gräbt wie verrückt!','Mimi is digging like crazy!'],
    ['Mimi macht ein Nickerchen. Zzz…','Mimi is taking a nap. Zzz…'],
    ['Ada · Mimi (Rot) hält bis zum ersten eigenen Zug durch!','Ada · Mimi (Rot) hangs on until their first turn!'],
    ['Mimi wurde vor dem ersten Zug gerettet!','Mimi was rescued before the first turn!'],
    ['Mimi ist zurück an Land!','Mimi is back on land!'],
    ['Mimi · Mir is fad. Immer des Gleiche!','Mimi · I’m bored. Always the same!'],
    ['Sitzplatz für Rot!','Rot holds the perch!'],
    ['Fisch 1 von 3! Fauch-Jet aufgetankt.','Fish 1 of 3! Test Jet refueled.'],
    ['Letzte Chance! 1 LP pro Katze · Flutpause bis Runde 14','Last chance! 1 HP per cat · Tide paused until round 14'],
    ['Mimi (Rot), du bist dran!','Mimi (Rot), you’re up!'],
    ['Mimi an Otto · Heut gehst du baden, Schatzerl.','Mimi to Otto · You’re taking a dip today, sweetheart.'],
    ['Mimi an Otto · Die Rechnung von vorher is no offen.','Mimi to Otto · We still have a score to settle.'],
    ['Mimi (Rot) serviert Otto (Blau) ein K. o. per Bierkrug!','Mimi (Rot) serves Otto (Blau) a beer mug KO!'],
    ['Otto (Blau) hat alle neun Leben verbraucht.','Otto (Blau) has used up all nine lives.'],
    ['Otto (Blau) ist baden gegangen.','Otto (Blau) took a dip.'],
    ['Flut · Otto (Blau) ist baden gegangen.','Tide · Otto (Blau) took a dip.']
  ])assert.equal(notice(german),english);
});

test('weapon names come from the table, unknown ones stay',()=>{
  assert.equal(notice('Fauch-Jet abgelegt.'),'Test Jet put away.');
  assert.equal(notice('Fauch-Jet abgelegt.',{},{}),'Hiss Jet put away.');
  assert.equal(notice('Mimi findet Wollrakete',{},undefined),'Mimi finds Yarn Rocket');
  assert.equal(notice('Mimi findet Mausefalle'),'Mimi finds Mausefalle');
  assert.equal(notice('Mimi findet constructor'),'Mimi finds constructor');
});

test('an unnamed cat is translated, a cat with that very name is not',()=>{
  assert.equal(notice('Eine Katze steht im Weg.'),'A cat is in the way.');
  assert.equal(notice('Eine Katze steht im Weg.',{cats:[{name:'Eine Katze'}]}),'Eine Katze is in the way.');
});

test('the tab: news keep action and team, the state keeps its numbers',()=>{
  for(const [german,english] of [
    ['Mimi schuldet 20 LP zum nächsten Zugende. „Zusammen oder getrennt?“','Mimi owes 20 HP at the end of their next turn. “Together or separate?”'],
    ['Mimi übernimmt 20 LP Zeche. „Na gut, zahlt halt wer anderer.“','Mimi takes over the 20 HP tab. “Fine, someone else pays, then.”'],
    ['Mimi zahlt mit den letzten 7 LP. „Sperrstunde!“','Mimi pays with their last 7 HP. “Closing time!”'],
    ['Mimi zahlt 20 LP Zeche. „Stimmt so, danke!“','Mimi pays the 20 HP tab. “Keep the change, thanks!”'],
    ['Eine Katze ist raus, die Zeche ist erledigt. „Geht aufs Haus.“','A cat is out, the tab is settled. “On the house.”']
  ])assert.deepEqual(translate(freeze({billNote:{action:'pay',text:german,team:1}}),NAMES),{billNote:{action:'pay',text:english,team:1}});
  const bill=(due,tip)=>translate(freeze({bill:{owner:3,amount:20,turns:2,hand:false,due,tip,seen:true}}),NAMES).bill;
  assert.deepEqual(bill('Fällig nach 3 weiteren Zügen','Jetzt per Pfotenhieb oder Bierdeckel'),
    {owner:3,amount:20,turns:2,hand:false,due:'Due after 3 more turns',tip:'Pass it now: Paw Nudge or beer mat',seen:true});
  assert.equal(bill('Fällig nach dem nächsten Zug','').due,'Due after the next turn');
  assert.equal(bill('Fällig nach diesem Zug','').due,'Due after this turn');
  for(const [german,english] of [['Der Bierdeckel rutscht noch','The beer mat is still sliding'],
    ['Ohne Pfotenhieb keine Weitergabe','Can’t pass it without Paw Nudge'],
    ['Nächster Teamzug · Pfote oder Deckel','Next team turn · paw or beer mat'],
    ['Keine Weitergabe mehr','No more passing']])assert.equal(bill('',german).tip,english);
});

test('the report of a match in all its parts',()=>{
  for(const [german,english] of [
    ['Mimi geht baden.','Mimi takes a dip.'],
    ['Mimi (Rot) geht baden. Waffe · Wollrakete.','Mimi (Rot) takes a dip. Weapon · Yarn Rocket.'],
    ['Mimi verliert die letzten LP. Schuss · Wollrakete.','Mimi loses their last HP. Shot · Yarn Rocket.'],
    ['Mimi ist raus. Ursache · Sturz.','Mimi is out. Cause · Fall.'],
    ['Mimi ist raus. Kettenreaktion.','Mimi is out. Chain reaction.'],
    ['Mimi ist raus. Kettenreaktion · Krügerl. Zeche erloschen.','Mimi is out. Chain reaction · Beer mug. Tab cleared.'],
    ['Eine Katze ist raus.','A cat is out.'],
    ['Dr. Maunz geht baden. Waffe · St. Schnurrs Glocke. 2× weitergereicht. Dr. Otto zahlt 20 LP.',
      'Dr. Maunz takes a dip. Weapon · St. Purr’s Bell. Passed on 2×. Dr. Otto pays 20 HP.'],
    ['Die Flut erwischt Mimi (Rot). Zeche erloschen. Keine Zahlung.','The tide catches Mimi (Rot). Tab cleared. No payment.'],
    ['Remis. Die Flut erwischt Mimi.','Draw. The tide catches Mimi.'],
    ['Remis. Alle Teams ausgeschieden.','Draw. All teams eliminated.'],
    ['Flutwertung · 3 zu 2 Katzen.','Tide score · 3 to 2 cats.'],
    ['Flutwertung · 150 zu 120 LP. Otto zahlt 20 LP.','Tide score · 150 to 120 HP. Otto pays 20 HP.'],
    ['Otto zahlt 7 LP.','Otto pays 7 HP.'],
    ['1× weitergereicht. Otto zahlt 20 LP.','Passed on 1×. Otto pays 20 HP.'],
    ['1× weitergereicht. Zeche erloschen. Keine Zahlung.','Passed on 1×. Tab cleared. No payment.']
  ])assert.equal(translate(freeze({roundReport:german}),NAMES).roundReport,english);
});

// The comparisons of ClawLobby.cpp on the message of the room.
const ANSWERS=['Der Raum ist bereits voll.','Die Einladung ist ungültig oder abgelaufen.','Die Partie läuft bereits.',
  'Die Spielversionen passen nicht zusammen.','Der Raum ist nicht erreichbar.','DNS findet den Raum noch nicht. Bitte später erneut beitreten.',
  'Schutz nicht bestätigt. Bitte Shields Up in Tailscale prüfen.','Der Gastgeber hat das Spiel beendet.',
  'Ein Mitspieler hat die Partie verlassen.',' hat das Spiel verlassen.',' ist nicht zurückgekehrt.',
  'Die Lobby war zu lange offen und wurde geschlossen.'];
const compared=text=>text.startsWith('Verbindung unterbrochen')||text.startsWith('Warte auf die Zusage')||
  text.startsWith('Warte auf Mimi …')||text.startsWith('Warte auf Mitspieler …')||
  text==='Die Verbindung zum Gastgeber ist abgebrochen.'||ANSWERS.some(a=>text.endsWith(a));
const ROOM=[...ANSWERS.map(a=>a[0]===' '?'Mimi'+a:a),
  'Das Online-Spiel wurde wegen eines internen Fehlers beendet.','Karte oder Regelwerk ist unbekannt.',
  'Der Internetzugang konnte nicht geöffnet werden. Bitte Tailscale und Funnel prüfen.','Der Internetzugang des Raums wurde beendet.',
  'Die Partie war zu lange unterbrochen.','Spieldaten sind verloren gegangen. Die Partie kann nicht fortgesetzt werden.',
  'Die Verbindung zum Gastgeber ist abgebrochen.','Online-Spiel beendet.','Verbindung unterbrochen. Neuer Versuch läuft … Noch 31 s.',
  'Alle Plätze sind belegt oder reserviert. Neuer Versuch läuft …',
  'Die Partie läuft bereits. Zurück kann nur, wer das Spiel nicht beendet hat.',
  'Die Partie wurde wegen eines Verbindungs- oder Spielfehlers beendet.',
  'Tailscale ist offline. Bitte Verbindung und Anmeldung prüfen.','Bitte MagicDNS für den Spielrechner prüfen.',
  'Tailscale ist nicht installiert. Bitte Tailscale installieren und erneut versuchen.',
  'Der vorherige Raum wird noch geschlossen. Bitte gleich erneut prüfen.',
  'Tailscale ist nicht verbunden. Bitte in der Taskleiste verbinden und erneut versuchen.',
  'Eine andere Tailscale-Freigabe ist bereits aktiv und bleibt unverändert. Bitte zuerst dort beenden.',
  'Auf diesem Computer läuft bereits ein Online-Spiel.',
  'Der Schutzhelfer kann hier nicht unabhängig laufen. Starte das Spiel direkt im Windows-Explorer.',
  'Die Schutzprüfung für den Internetzugang ist fehlgeschlagen. Bitte erneut versuchen.',
  'Funnel muss für Port 8443 freigegeben sein.','Der öffentliche Raum ist noch nicht erreichbar. Bitte erneut versuchen.',
  'Bitte in der Tailscale-Verwaltung prüfen, ob HTTPS und Funnel freigeschaltet sind.',
  'Der Raum ist noch nicht im DNS sichtbar. Neuer Versuch läuft …','Der Online-Raum wird geöffnet …',
  'Verbindung zum Gastgeber wird aufgebaut …','Warte auf Mimi … Noch 12 s.','Warte auf Mitspieler … Noch 12 s.',
  'Die Partie wurde abgebrochen. Weiter mit der übrigen Gruppe? F5 sagt zu, F10 verlässt den Raum.',
  'Der Gastgeber schlägt eine Revanche vor. F5 sagt zu, F10 verlässt den Raum.',
  'Die Plätze wurden neu verteilt. F5 sagt zu, F10 verlässt den Raum.','Warte auf den Start durch den Gastgeber …',
  'Alle sind da. Enter startet die Partie.','Mimi ist getrennt. Der Platz bleibt noch 15 s reserviert.',
  'Partie abgebrochen. Mimi ist getrennt. Der Platz bleibt noch 15 s reserviert.','Mimi antwortet gerade nicht …',
  'Partie abgebrochen. Ihr könnt mit der übrigen Gruppe neu starten.','Warte auf die Zusage von Mimi, Otto …',
  'Einladung mit F9 kopieren und verschicken.',
  'Die Spielversionen passen nicht zusammen (hier 0123abcd, dort unbekannt). Bitte alle dasselbe Spielpaket verwenden.',
  'Ein Gast wurde abgewiesen. Die Spielversionen passen nicht zusammen (hier 0123abcd, dort 89abcdef). Bitte alle dasselbe Spielpaket verwenden.',
  'Ein Mitspieler musste wegen eines Spielfehlers abbrechen.','Die Zeit für die Revanche ist abgelaufen. Der Raum ist geschlossen.',
  'Das Update ist ungültig oder nicht signiert. Die bisherige Version bleibt erhalten.',
  'Der Gastgeber hat eine ältere Version. Bitte zuerst beim Gastgeber aktualisieren.',
  'Die Online-Partie wurde durch einen Fehler beendet.','Die Verbindung hat Spielzüge verloren. Bitte startet eine neue Partie.',
  'Dieser Rechner kommt mit der Partie nicht mehr mit.',
  'Die Partie ist auf den Rechnern auseinandergelaufen. Bitte startet eine neue Partie.'];
test('every room message is translated without breaking a comparison in C++',()=>{
  for(const text of ROOM){
    const out=net(text),english=compared(text)?out.messageText:out.message;
    if(compared(text))assert.equal(out.message,text);else assert.equal('messageText' in out,false,text);
    assert.equal(typeof english,'string',text);
    assert.notEqual(english,text);
    assert.doesNotMatch(english,GERMAN,text);
    assert.ok(english.length<=160,text);
  }
});

test('room messages keep names, codes and numbers',()=>{
  const rest=freeze({state:'lobby',host:true,seat:0,names:['Rot','Zeche','Otto'],code:'CLAW1.pc.example.ts.net.abc',link:'guest',left:12});
  assert.deepEqual(net('Partie abgebrochen. Zeche ist getrennt. Der Platz bleibt noch 15 s reserviert.',rest),
    {...rest,message:'Match aborted. Zeche is disconnected. The seat stays reserved for 15 s.'});
  assert.deepEqual(net('Warte auf die Zusage von Zeche, Otto …',rest),
    {...rest,message:'Warte auf die Zusage von Zeche, Otto …',messageText:'Waiting for Zeche, Otto to accept …'});
  assert.equal(net('Verbindung unterbrochen. Neuer Versuch läuft … Noch 31 s.').messageText,'Connection interrupted. Retrying … 31 s left.');
  assert.equal(net('Verbindung unterbrochen. Nach 15 s kann ein anderer Gast deinen Platz übernehmen. Verbindungsversuche noch 29 s.').messageText,
    'Connection interrupted. After 15 s another guest can take your seat. Retrying for another 29 s.');
  assert.equal(net('Warte auf Mitspieler … Noch 9 s.').messageText,'Waiting for other players … 9 s left.');
  assert.equal(net('Warte auf Mitspieler … Noch 9 s.',{names:['Mitspieler']}).messageText,'Waiting for Mitspieler … 9 s left.');
  assert.equal(net('Die Spielversionen passen nicht zusammen (hier 0123abcd, dort unbekannt). Bitte alle dasselbe Spielpaket verwenden.').message,
    'The game versions don’t match (here 0123abcd, there unknown). Everyone must use the same game package.');
});

test('local errors and the update check',()=>{
  for(const text of ['Fehler in der lokalen Spielverbindung.',
    'Windows verweigert den Schreibzugriff. Bitte Ordnerrechte und Virenschutz prüfen.','Das Laufwerk ist voll.',
    'Ein anderes Programm sperrt eine Spieldatei.','Das Laufwerk meldet einen Lese- oder Schreibfehler.',
    'Eine Datei ist unvollständig oder beschädigt.',
    'Die installierte Version lässt sich nicht prüfen. Bitte einmalig die vollständige ZIP in einen neuen Ordner entpacken.',
    'Diese Version ist bereits installiert.','Das Paket ist älter als die installierte Version.','Diese Anfrage kennt der Prüfer nicht.',
    'Die vorbereitete Kopie ist nicht mehr vollständig. Bitte das Update neu vorbereiten.',
    'Clawtillery liegt direkt auf dem Laufwerk. Bitte das Spiel zuerst in einen eigenen Ordner verschieben.',
    'Die Signatur des Pakets ist ungültig. Bitte Clawtillery-Win64.zip erneut laden.']){
    const {error}=translate(freeze({error:text}));
    assert.notEqual(error,text);
    assert.doesNotMatch(error,GERMAN,text);
    assert.equal(net(text).message,error);
  }
  assert.equal(translate({error:'Unbekannte Mission: 99'}).error,'Unknown mission: 99');
  assert.equal(translate({error:'Zu wenig Platz neben dem Spielordner. Nötig sind 900 MB, frei sind 12 MB.'}).error,
    'Not enough space next to the game folder. 900 MB needed, 12 MB free.');
  assert.equal(translate({error:'Zu wenig Platz im Windows-Ordner Temp. Nötig sind 90 MB, frei sind 12 MB.'}).error,
    'Not enough space in the Windows Temp folder. 90 MB needed, 12 MB free.');
});

// The texts are read from Release.cjs itself, so a new cause cannot reach an English player untranslated.
test('an update from the host speaks English, from the first check to a failed attempt',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../runtime/Release.cjs'),'utf8'),{GuestUpdate}=require('../runtime/Release.cjs');
  const german=/[äöüß]|\b(Die|Das|Der|Ein|Eine|Bitte|nicht|wird|werden|Laufwerk)\b/,check=text=>{
    const english=net(text).message;
    assert.doesNotMatch(english,german,text);
    assert.ok(english.length<=160,`${english.length} characters, the game shows 160: ${english}`);
  };
  const causes=[...source.matchAll(/(?:new Hint\(|\?|:)\s*'([^'\n]+\.)'/g)].map(m=>m[1])
    .filter(text=>source.includes(`Hint('${text}'`)||/^(Das Angebot|Das Laufwerk|Seit 90|Windows verweigert|Ein anderes|Eine Datei)/.test(text));
  assert.ok(causes.length>=10,`${causes.length} causes found`);
  causes.push('Die Verbindung zum Gastgeber wurde unterbrochen.','Zu wenig Platz neben dem Spielordner. Nötig sind 900 MB, frei sind 12 MB.');
  for(const text of causes) {
    let failed;
    GuestUpdate.prototype.problem.call({fail:x=>{failed=x;}},{code:'none'});
    check(failed.replace('Eine Datei ist unvollständig oder beschädigt.',()=>text));
    check(`Letzter Versuch: ${text.slice(0,97)} Eine neuere Spielversion ist verfügbar.`);
  }
  const status=(state,work)=>GuestUpdate.prototype.status.call({state,work,local:{},remote:{}}).message;
  for(const state of ['check','offer','loading','ready','restart'])check(status(state));
  const works=[...source.matchAll(/this\.track\('([^']+)'/g)].map(m=>m[1]);
  assert.equal(works.length,3);
  for(const text of works)check(status('loading',{text,total:8,done:3}));
});
