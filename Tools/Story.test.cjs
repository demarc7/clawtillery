'use strict';
// Starts all 32 original missions through the real Host and Match.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {test}=require('node:test');
const {Host,localView}=require('../runtime/Host.cjs');

const rivals=['Mistkübel-Banditen','Hafenkater','Frostpfoten-Syndikat','Samthalsband'];
const chapters=['Zaunkrieg','Ebbe','Kaltfront','Die feine Gesellschaft'];
const view={width:640,height:360,inputs:[]};
// Settings of a free match, none of which may leak into a mission.
const noise={voice:'off',level:'tavern',scheme:'brawl',players:4,catsPerTeam:4,bots:0,botLevel:1,cratesPerRound:4,seed:7};
const cache=fs.mkdtempSync(path.join(os.tmpdir(),'claw-story-'));
test('Campaign',async t=>{try {
  assert.equal(CT.MISSIONS.length,32);
  const original=JSON.stringify(CT.MISSIONS),host=new Host(cache);
  const start=init=>host.frame({...view,steps:0,quality:'low',init});

  CT.MISSIONS.forEach((m,i)=>{
    const label=`Mission ${i+1} ${m.title}`;
    const first=start({...noise,story:i+1}),cfg=host.match.sim.cfg;
    const want={mission:i,mode:m.goal,level:m.level,seed:m.seed,sky:m.sky,weather:m.weather,hp:m.hp,
      scheme:m.goal==='precision'?'artillery':m.scheme,limit:m.limit,turnTime:m.goal==='race'?m.limit:60,suddenDeath:20};
    for(const [key,value] of Object.entries(want))assert.equal(cfg[key],value,`${label}: ${key}`);

    assert.equal(first.hour,m.sky,label+' hour');
    assert.deepEqual(first.teams.map(t=>t.name),['Verandapfoten',rivals[Math.floor(i/8)]],label);
    const ready=[12,8,35,4,35,16,35,35,35,8,4,16,35,35,8,48,35,35,16,4,8,35,48,35,35,8,4,35,48,35,8,48];
    assert.equal(CT.WEAPON_ORDER.filter(k=>host.match.sim._canUse(0,k)).length,ready[i],label+' supply');
    assert.equal(first.cats.length,2*m.cats,`${label}: cats`);
    for(const team of [0,1])assert.equal(first.cats.filter(c=>c.team===team).length,m.cats,`${label}: team ${team}`);
    if(m.boss)assert.ok(first.cats.some(c=>c.team===1&&c.name===m.boss),`${label}: boss`);
    assert.equal(Boolean(host.match._isBot()),first.turn.team===1,`${label}: bot seat`);

    assert.equal(first.book.length,32,`${label}: book`);
    const page=first.book[i];
    assert.equal(page.title,m.title);assert.equal(page.story,m.story);
    assert.equal(page.chapter,chapters[Math.floor(i/8)]);
    assert.ok(page.aim&&!/undefined|NaN/.test(page.aim+page.facts),`${label}: aim`);
    const [ours,theirs]=[0,1].map(team=>first.cats.filter(c=>c.team===team&&c.alive&&c.hp>0));
    const englishPage=localView(first,true).book[i],english=englishPage.facts;
    assert.equal(page.boss,m.goal==='boss',label);
    assert.equal(englishPage.boss,page.boss,label);
    if(m.goal==='race'){
      assert.deepEqual([ours.length,theirs.length],[1,0],label);
      assert.equal(page.facts,`Eine Katze gegen die Uhr · ${cfg.turnTime} Sekunden`,label);
      assert.equal(english,`One cat against the clock · ${cfg.turnTime} seconds`,label);
    }else if(m.goal==='boss'){
      assert.equal(theirs.length,1,label);
      assert.ok(page.facts.startsWith(`${ours.length} Katzen gegen ${theirs[0].name} · `),label);
      assert.ok(english.startsWith(`${ours.length} cats vs. ${theirs[0].name} · `),label);
    }else{
      assert.equal(ours.length,theirs.length,label);
      assert.ok(page.facts.startsWith(`Katzen pro Team: ${ours.length} · Gegner: `),label);
      assert.ok(english.startsWith(`Cats per team: ${ours.length} · Rivals: `),label);
    }

    let next;
    for(let n=0;n<4;n++)next=host.frame({...view,steps:8});
    assert.ok(next.time>first.time,`${label}: clock`);
    assert.equal(next.book,undefined,`${label}: book only once`);
    const {story,cats,goal,limit,points,status,mark}=next.chapter;
    assert.deepEqual({story,cats,goal,limit},{story:i+1,cats:m.cats,goal:m.goal,limit:m.limit},label);
    assert.ok(Array.isArray(points)&&status&&!/undefined|NaN/.test(status),`${label}: status`);
    if(m.goal==='race')assert.equal(mark.length,3,`${label}: goal marker`);

    if(i%8===0) {
      start({...noise,story:i+1});
      const noisy=host.match.sim.cfg;
      start({story:i+1});
      assert.deepEqual(host.match.sim.cfg,noisy,`${label}: free match settings leaked`);
    }
  });

  const free=start({voice:'off',level:'backyard',seed:1101});
  assert.equal(free.chapter,undefined);
  assert.equal(free.teams.length,4);assert.equal(free.cats.length,16);
  for(const story of [0,33,1.5,'1'])assert.throws(()=>start({story}),/Unbekannte Mission/);
  assert.equal(JSON.stringify(CT.MISSIONS),original,'campaign data changed');
  console.log('Story: all 32 missions checked');

  const fresh=init=>new Host(cache).frame({...view,steps:0,quality:'low',init});
  const run=frames=>{
    let last;
    for(let n=0;n<frames;n++)last=host.frame({...view,steps:8});
    return last;
  };
  const opening=({active,time,wind,arsenal,turn,chapter,cats})=>({active,time,wind,arsenal,chapter,
    turn:[turn.team,turn.round,turn.phase],
    cats:cats.map(({id,team,name,x,y,z,hp,alive})=>({id,team,name,x,y,z,hp,alive}))});

  await t.test('a rejected selection leaves the running mission alone',()=>{
    start({story:9});
    const {match}=host,before=run(4);
    for(const story of [0,33,-1,NaN,'9'])assert.throws(()=>start({story}),/Unbekannte Mission/);
    assert.ok(host.match===match,'running match was replaced');
    assert.equal(host.mission,8);
    const later=run(4);
    assert.equal(later.chapter.story,9);
    assert.deepEqual(later.teams.map(team=>team.name),['Verandapfoten','Hafenkater']);
    assert.ok(later.time>before.time,'running mission stopped');
  });

  await t.test('a rejected free match leaves the running mission alone',()=>{
    start({story:9});
    const {match,scene}=host,before=run(4),base={level:'backyard',seed:1101};
    for(const [init,error] of [
      [{...base,level:'nirgendwo'},/Unknown level/],
      [{...base,scheme:'nirgendwo'},/Unknown scheme/],
      [{...base,seed:1.5},/seed must be/],
      [{...base,players:1},/players must be/],
      [{...base,catsPerTeam:9},/catsPerTeam must be/]
    ]) {
      assert.throws(()=>start(init),error);
      assert.ok(host.match===match,`${error}: running match was replaced`);
      assert.ok(host.scene===scene,`${error}: running scene was replaced`);
      const kept=host.frame({...view,steps:0});
      assert.equal(kept.chapter?.story,9,`${error}: chapter lost`);
      assert.deepEqual(kept.teams.map(team=>team.name),['Verandapfoten','Hafenkater'],`${error}: team names`);
    }
    const later=run(4);
    assert.equal(later.chapter.story,9);
    assert.ok(later.time>before.time,'running mission stopped');
  });

  await t.test('advancing into the next chapter equals a direct start',()=>{
    for(const story of [8,16,24]) {
      const label=`Mission ${story} to ${story+1}`,first=start({story});
      const held=host.frame({...view,steps:8,inputs:[{pause:true}]});
      assert.equal(host.match.paused,true,`${label}: pause`);
      assert.equal(held.time,first.time,`${label}: paused clock`);
      host.match.ui.menu=true;
      const next=start({story:story+1});
      assert.equal(host.match.paused,false,`${label}: pause leaked`);
      assert.equal(next.menu,false,`${label}: menu leaked`);
      assert.equal(next.chapter.story,story+1,label);
      assert.deepEqual(next.teams.map(team=>team.name),['Verandapfoten',rivals[story/8]],label);
      assert.deepEqual(opening(next),opening(fresh({story:story+1})),`${label}: opening`);
      assert.ok(run(4).time>next.time,`${label}: clock`);
    }
  });

  await t.test('mission one preserves gold rolls and never uses an ammo override',()=>{
    start({story:1});
    const s=host.match.sim;
    assert.equal(s.cfg.ammo,undefined);s.turn.round=5;s.lootRng=()=>.03;
    assert.equal(s._crateKind([]),'gold');
  });
  // Keep the first two lessons winnable from the real spawn with normal input.
  const firstShot=(story,aim,ticks)=>{
    start({story,voice:'off'});
    const m=host.match,s=m.sim,events=[];
    for(let i=0;i<300&&s.turn.phase==='start';i++)m.step();
    assert.equal(s.turn.phase,'aim');
    const fire=actions=>events.push(...m.step({actions}));
    fire([...aim,{a:'fireDown'}]);
    for(let i=1;i<ticks;i++)fire([]);
    if(s.turn.charging)fire([{a:'fireUp'}]);
    for(let i=0;i<400&&s.turn.team===0&&s.turn.phase!=='over';i++)fire([]);
    assert.equal(events.find(e=>e.e==='fire')?.weapon,'yarnRocket');
    assert.ok(events.some(e=>e.e==='dmg'&&s.catById(e.catId)?.team===1&&e.loss>=25));
    return s;
  };
  await t.test('Zaungäste opens with a clean shot at the original aim and a prompt bot turn',()=>{
    const s=firstShot(1,[],54);
    assert.equal(s.turn.team,1);
    assert.ok(s.time<12,'the bot should have control within 12 seconds of simulation');
  });
  await t.test('both opening rivals stay in clear view before and after Q',()=>{
    const {sub,dot,norm,cross}=globalThis.CT3D.V3;
    for(const height of [1080,1200]){
      start({story:1,voice:'off'});
      const step=inputs=>host.frame({width:1920,height,steps:4,inputs});
      for(let i=0;i<70;i++)step([]);
      for(const aim of [false,true]){
        if(aim)step([{key:'Q',down:true}]);
        for(let i=0;i<15;i++)step([]);
        const {camera:{pos,target,fov,up},cats}=step([]);
        assert.equal(host.match.ui.aimMode,aim);
        const look=norm(sub(target,pos)),side=norm(cross(look,up)),rise=cross(side,look);
        const rivals=cats.filter(c=>c.team===1);
        assert.equal(rivals.length,2);
        for(const c of rivals){
          const ray=sub([c.x,c.y,c.z],pos),half=dot(ray,look)*Math.tan(fov/2);
          assert.ok(!c.covered&&Math.max(Math.abs(dot(ray,side))*height/1920,Math.abs(dot(ray,rise)))<half,
            `rival ${c.id} out of sight at 1920x${height}, aim=${aim}`);
        }
      }
    }
  });
  await t.test('Zaungäste caps both healing paths at starting HP, including the amount shown',()=>{
    start({story:1});
    const s=host.match.sim;
    for(const c of s.cats){
      for(const type of ['health','epic']){
        c.hp=94;
        s._pickup(c,{type});
        assert.equal(c.hp,100);
        assert.equal(s.takeEvents().find(e=>e.e==='pickup').what,'+6 LP');
        s._pickup(c,{type});
        assert.equal(c.hp,100);
        s.takeEvents();
      }
    }
    start({story:3});
    const next=host.match.sim,cat=next.activeCat();
    next._pickup(cat,{type:'health'});
    assert.equal(cat.hp,next.cfg.hp+25,'later missions still allow overhealing');
  });
  await t.test('Wollnachhilfe accepts a full shot 43 degrees left and 14 degrees below level',()=>{
    const s=firstShot(2,[{a:'aim',dyaw:-43*Math.PI/180,dpitch:-14*Math.PI/180-.35}],96);
    assert.equal(s.turn.winner,0);
    assert.equal(s.arena.damage,50);
    assert.equal(host.frame({...view,steps:0}).chapter.status,'Wollrakete 50/25 · Zug 1 von 3');
  });
  await t.test('Wollnachhilfe credits only a friendly rocket and its consequences',()=>{
    const first=start({story:2});
    assert.match(first.book[1].aim,/Wollrakete/);
    const s=host.match.sim,me=s.activeCat(),[a,b,c]=s.cats.filter(q=>q.team===1);
    const rocket={id:1,sourceId:me.id,weapon:'yarnRocket'};
    s.damage(a,35,me.id); // A strike, even with the rocket selected.
    s.damage(a,5,me.id,false,{...rocket,weapon:'litter'});
    s.damage(a,5,b.id,false,{...rocket,sourceId:b.id});
    s.damage(a,5,b.id,false,rocket);
    s.damage(me,5,me.id,false,rocket);
    s._drown(b,false);
    assert.equal(s.arena.damage,0);
    s.damage(a,9,me.id,false,rocket);
    CT.markKnock(a,me.id,rocket);
    CT.landCat(s,a,500);
    assert.equal(s.arena.damage,25,'9 explosive damage and 16 from the fall');
    CT.markKnock(c,me.id,rocket);
    s._drown(c,false);
    assert.equal(s.arena.damage,125,'the water counts only the HP remaining');
    host.match.step();
    assert.equal(s.turn.winner,0);
  });
  await t.test('Kettenblitz cannot pass Wollnachhilfe but still passes Neffenschießen',()=>{
    for(const story of [2,10]){
      start({story});
      const m=host.match,s=m.sim,target=s.cats.find(c=>c.team===1);
      for(let i=0;i<300&&s.turn.phase==='start';i++)m.step();
      s.turn.round=2;
      const {x,y,z}=target;
      m.step({actions:[{a:'select',w:'thunder'},{a:'target',x,y:y-9,z}]});
      for(let i=0;i<80&&s.turn.phase!=='over';i++)m.step();
      assert.equal(target.hp,65);
      assert.equal(s.arena.damage,story===2?0:35);
      assert.equal(s.turn.winner,story===2?null:0);
    }
  });
  await t.test('optional cast keeps positions, objectives, bosses and missing profile seats',()=>{
    for(const story of [1,8,32]){
      const raw=start({story});
      const teams=[{cats:['Ö','Ignorieren','Anderl'],looks:[{breed:3,dub:12,hat:2},{hat:3},{fur:4}],ammo:{},cpu:3},{cats:['Hacker']}];
      if(story>1)teams[0].cats[0]='Käpt’n Mausezahn';
      const personal=start({story,storyCrew:5,teams});
      assert.deepEqual(personal.chapter,raw.chapter);
      assert.deepEqual(personal.teams,raw.teams);
      assert.deepEqual(personal.cats.filter(c=>c.team===1),raw.cats.filter(c=>c.team===1));
      const crew=personal.cats.filter(c=>c.team===0);
      assert.equal(crew[0].name,teams[0].cats[0]);
      assert.equal(host.match.sim.cats.find(c=>c.team===0).look.dub,12);
      assert.equal(crew[1].name,raw.cats.filter(c=>c.team===0)[1].name);
      const physics=x=>x.cats.map(({x,y,z,hp,yaw})=>[x,y,z,hp,yaw]);
      assert.deepEqual(physics(raw),physics(personal));
    }
  });

  await t.test('mission progress follows the state of the simulation',()=>{
    const shown=(story,change)=>{
      start({story});
      change(host.match.sim);
      return host.frame({...view,steps:0}).chapter;
    };
    const arena=values=>sim=>{sim.arena={...sim.arena,...values};};
    const sidekick=sim=>sim.cats.find(c=>c.team===1&&c.id!==sim.turn.catId&&c.name!=='Captain Kipper');

    const win=shown(1,sim=>{sidekick(sim).hp=0;});
    assert.equal(win.status,'1 Gegner übrig');
    assert.equal(win.share,.5);

    assert.equal(shown(3,sim=>{sim.turn.round=4;}).status,'2 Gegner übrig · Runde 4 von 10');
    host.match.sim.turn.round=11;
    assert.equal(host.frame({...view,steps:0}).chapter.status,'2 Gegner übrig · Runde 10 von 10');

    const boss=shown(16,sim=>{
      sidekick(sim).hp=0;
      sim.cats.find(c=>c.name==='Captain Kipper').hp=12.3;
      sim.turn.round=2;
    });
    assert.equal(boss.status,'Captain Kipper: 13 LP · Runde 2 von 15');

    const shots=shown(26,arena({damage:40.6,turns:2}));
    assert.equal(shots.status,'40 von 65 Schaden · Züge 2 von 3');
    assert.equal(shots.share,40.6/65);

    const race=shown(27,arena({stage:2}));
    assert.equal(race.status,'Etappe 3 von 4');
    assert.equal(race.share,.5);

    const crown=shown(30,arena({points:[1,2]}));
    assert.equal(crown.status,'1 von 3 Zügen gehalten');
    assert.equal(crown.share,1/3);
    const single=CT.MISSIONS.findIndex(m=>m.goal==='crown'&&m.limit===1)+1;
    assert.equal(shown(single,()=>{}).status,'0 von 1 Zug gehalten');
  });

  await t.test('a defeated boss is reported by name until the match is over',()=>{
    const missions=CT.MISSIONS.map((m,i)=>({story:i+1,goal:m.goal,boss:m.boss})).filter(m=>m.goal==='boss');
    assert.equal(missions.length,5);
    for(const {story,boss} of missions) {
      start({story});
      const foes=host.match.sim.cats.filter(c=>c.team===1&&c.alive);
      assert.deepEqual(foes.map(c=>c.name),[boss],`Mission ${story}: rivals`);
      foes[0].hp=0;
      assert.equal(host.frame({...view,steps:0}).chapter.status,`${boss} besiegt`,`Mission ${story}: status`);
    }

    start({story:16});
    const {sim}=host.match;
    sim.cats.find(c=>c.name==='Captain Kipper').hp=0;
    for(let n=0;n<900&&sim.turn.phase!=='over';n++)
      assert.equal(run(1).chapter.status,'Captain Kipper besiegt');
    assert.equal(sim.turn.phase,'over',`boss mission still in phase ${sim.turn.phase} at ${sim.time} s`);
    assert.equal(sim.turn.winner,0);
    const won=host.frame({...view,steps:0}).chapter;
    assert.equal(won.story,16);
    assert.equal(won.status,'Captain Kipper besiegt');
  });

  await t.test('an idle race is lost and its rematch starts clean',()=>{
    const first=opening(start({story:27})),{match}=host,{limit}=CT.MISSIONS[26];
    for(let n=0;n<(2*limit+30)*60&&match.sim.turn.phase!=='over';n++)match.step();
    assert.equal(match.sim.turn.phase,'over',`race still in phase ${match.sim.turn.phase} at ${match.sim.time} s`);
    const lost=run(1);
    assert.equal(lost.turn.phase,'over','lost race went on');
    assert.equal(lost.chapter.story,27);
    assert.ok(lost.chapter.share<1,'idle race counted as finished');
    const again=start({story:27});
    assert.ok(host.match!==match,'rematch kept the lost match');
    assert.deepEqual(opening(again),first);
    assert.ok(run(4).time>again.time,'rematch clock');
  });

  await t.test('a boss rematch restores health and round',()=>{
    const first=opening(start({story:32})),{sim}=host.match;
    for(const cat of sim.cats)cat.hp=1;
    sim.turn.round=9;
    assert.equal(host.frame({...view,steps:0}).chapter.status,'Lady Velvet: 1 LP');
    assert.deepEqual(opening(start({story:32})),first);
  });

  await t.test('a free match after a mission keeps nothing of the campaign',()=>{
    const init={level:'backyard',seed:1101};
    start({story:32});
    const match=start(init),{cfg}=host.match.sim;
    assert.equal(host.mission,-1);
    assert.equal(match.chapter,undefined);
    assert.ok(!Number.isInteger(cfg.mission)||cfg.mission<0,'mission rules leaked');
    for(const [key,value] of Object.entries({hp:100,turnTime:45,suddenDeath:12,scheme:'standard'}))
      assert.equal(cfg[key],value,key);
    for(const team of match.teams)assert.ok(!['Verandapfoten',...rivals].includes(team.name),team.name);
    assert.deepEqual(opening(match),opening(fresh(init)));
    assert.equal(run(4).chapter,undefined);
  });

  assert.equal(JSON.stringify(CT.MISSIONS),original,'campaign data changed by a rematch');
} finally {fs.rmSync(cache,{recursive:true,force:true});}});
