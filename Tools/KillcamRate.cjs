'use strict';
/* Clawtillery - how often would the killcam come? Bot matches of Tools/League.cjs, judged by runtime/Killcam.cjs.
 *   node Tools/KillcamRate.cjs [seconds=50] [first match=0] [step=1]
 * Prints one line per finished match and a summary. Changes no rule and writes no file. */
const {Bout,fixture}=require('./League.cjs');
const {Judge}=require('../runtime/Killcam.cjs');
const {CT}=globalThis;
const [seconds=50,first=0,step=1]=process.argv.slice(2).map(Number);
const maps=CT.Levels.list.map(l=>l.id),end=Date.now()+1000*seconds,counts=[],weapons={};
let turns=0;
for(let i=first;Date.now()<end;i+=step) {
  const bout=new Bout(fixture(i,476,maps,['standard','mayhem'])),judge=new Judge(bout.sim),shown=[];
  const tick=bout.match.step.bind(bout.match);
  bout.match.step=()=>{
    const events=tick(),v=judge.note(events);
    turns+=events.filter(e=>e.e==='turn').length;
    if(v&&judge.special(v)){shown.push(`${v.weapon} ${v.score} (${v.words})`);weapons[v.weapon]=(weapons[v.weapon]||0)+1;}
    return events;
  };
  while(!bout.done&&Date.now()<end+15000)bout.advance(500);
  if(!bout.done)break;
  counts.push(shown.length);
  console.log(JSON.stringify({match:i,level:bout.spec.level,scheme:bout.spec.scheme,shown}));
}
const spread={};
for(const n of counts)spread[n]=(spread[n]||0)+1;
console.log(JSON.stringify({matches:counts.length,turns,perMatch:+(counts.reduce((a,b)=>a+b,0)/Math.max(1,counts.length)).toFixed(2),spread,weapons}));
