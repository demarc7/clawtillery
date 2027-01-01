'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Host}=require('../runtime/Host.cjs');
const {weekly}=require('../runtime/Range.cjs');

function practice(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claw-range-')),host=new Host(dir);
  t.after(()=>{host.scene?.closeTiles();fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});});
  const frame=(steps,inputs=[],init)=>host.frame({width:1280,height:720,steps,inputs,init,quality:'low'});
  const open=options=>frame(0,[],{voice:'off',...options});
  const begin=()=>{
    let f=frame(0);
    for(let i=0;i<6&&f.turn.phase==='start';i++)f=frame(8);
    assert.equal(f.turn.phase,'aim');
    return f;
  };
  const fire=ticks=>{
    const key='LeftMouseButton';
    frame(1,[{key,down:true}]);
    for(let n=ticks-1;n>0;n-=8)frame(Math.min(n,8));
    let f=frame(1,[{key,down:false}]);
    for(let i=0;i<160&&f.turn.phase!=='over';i++)f=frame(8);
    assert.equal(f.turn.phase,'over');
    return f.range;
  };
  return {host,open,frame,begin,fire};
}

test('calendar week means local Monday through Sunday, including a 53rd week and the new year',()=>{
  const fixed=weekly('2026-W53');
  for(const date of [new Date(2026,11,28),new Date(2027,0,1),new Date(2027,0,3,23,59)])
    assert.deepEqual(weekly(null,date),fixed);
  assert.deepEqual(weekly(null,new Date(2027,0,4)),weekly('2027-W01'));
  assert.notEqual(fixed.seed,weekly('2027-W01').seed);
  assert.equal(weekly(null,new Date(2024,11,30)).code,'2025-W01');
  for(const invalid of ['2027-W00','2027-W53','2026-W54','2026-W3','2027','x',true])
    assert.throws(()=>weekly(invalid),/Woche|Kalenderwoche/);
});

test('F5 restores the firing line, wind, exact terrain and previous result, with no second score on redraw',t=>{
  const {host,open,frame,begin,fire}=practice(t);
  const init={range:'practice',level:'bath',scheme:'cratecraze',tavernBill:true,hotseat:true,players:4,bots:3};
  const first=open(init),s=host.match.sim,terrain=s.terrain.d.slice();
  assert.equal(first.level,'tavern');
  assert.equal(first.cats.length,2);
  assert.equal(first.chapter,undefined);
  assert.equal(host.hotseat,false);
  assert.equal(s.crateRate,0);
  assert.deepEqual(first.arsenal.filter(w=>w.enabled).map(w=>w.id),['yarnRocket']);
  const a=begin(),pos=s.activeCat(),before=[pos.x,pos.z];
  frame(8,[{key:'W',down:true},{key:'SpaceBar',down:true}]);
  frame(8,[{key:'W',down:false},{key:'SpaceBar',down:false}]);
  assert.deepEqual([pos.x,pos.z],before);
  const hit=fire(48);
  assert.deepEqual([hit.tries,hit.best,hit.score],[1,50,50]);
  assert.equal(Math.round(hit.shot.power*100),50);
  assert.equal(hit.shot.landing.length,3);
  assert.deepEqual(frame(8).range,hit);
  const again=open({...init,rangeRetry:true});
  assert.deepEqual(again.range.last,hit.shot);
  assert.deepEqual(again.wind,a.wind);
  assert.deepEqual(host.match.sim.terrain.d,terrain);
  begin();
  const second=fire(48);
  assert.deepEqual(second.shot,hit.shot);
  assert.deepEqual([second.tries,second.best,second.score],[2,50,50]);
  const free=open({players:3,level:'backyard'});
  assert.equal(free.range,undefined);
  assert.equal(free.teams.length,3);
  assert.ok(host.killcam);
});

test('the weekly key travels independently of setup, retry keeps changed aim and timeout never invents a landing',t=>{
  const {host,open,frame,begin,fire}=practice(t);
  const opts={range:'weekly',rangeCode:'2027-W01'};
  const first=open({...opts,seed:1,players:4,catsPerTeam:4,cratesPerRound:4,sensitivity:1.75});
  assert.equal(host.match.sensitivity,1.75);
  assert.equal(first.range.code,opts.rangeCode);
  const current=begin(),initial=host.match.sim.activeCat().yaw;
  frame(1,[{key:'Q',down:true},{dx:42,dy:-13}]);
  const result=fire(34);
  assert.notEqual(result.shot.yaw,initial);
  const retry=open({range:'weekly',rangeRetry:true});
  assert.equal(retry.range.code,opts.rangeCode);
  assert.equal(retry.seed,first.seed);
  assert.deepEqual(retry.wind,current.wind);
  const cat=host.match.sim.activeCat();
  assert.deepEqual([cat.yaw,cat.pitch],[result.shot.yaw,result.shot.pitch]);
  assert.deepEqual(retry.range.last,result.shot);
  begin();
  const replay=fire(34);
  assert.deepEqual(replay.shot,result.shot);
  const changed=open({...opts,rangeCode:'2027-W02',rangeRetry:true});
  assert.equal(changed.range.tries,0);
  assert.equal(changed.range.last,undefined);
  begin();
  host.match.sim.turn.timer=.01;
  let end=frame(1);
  for(let i=0;i<90&&end.turn.phase!=='over';i++)end=frame(8);
  assert.equal(end.turn.phase,'over');
  assert.equal(end.range.shot,undefined);
  assert.equal(end.range.score,0);
  assert.equal(open({story:1}).range,undefined);
});
