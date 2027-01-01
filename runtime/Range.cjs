'use strict';
// Local, one-rocket challenges use the existing trick rules. Retries stay
// in this Host, so their score and calendar week survive until the player leaves.
const DAY=86400000;
const monday=ms=>ms-((new Date(ms).getUTCDay()+6)%7)*DAY;
const firstWeek=year=>monday(Date.UTC(year,0,4));

// ISO weeks start on Monday and belong to the year containing their Thursday.
// Only the date at entry is local. Arithmetic on UTC days avoids DST transitions.
function weekly(code,now=new Date()){
  let start;
  if(code==null||code===''){
    start=monday(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()));
  }else{
    const match=typeof code==='string'&&/^([1-9]\d{3})-W(\d{2})$/.exec(code);
    if(!match)throw Error('Wochenwurf braucht einen Wochencode wie 2027-W01.');
    const year=Number(match[1]),week=Number(match[2]);
    start=firstWeek(year)+(week-1)*7*DAY;
    if(week<1||start>=firstWeek(year+1))throw Error('Ungültige Kalenderwoche.');
  }
  const year=new Date(start+3*DAY).getUTCFullYear(),date=new Date(start);
  const week=1+(start-firstWeek(year))/(7*DAY);
  // Use Monday's tested challenge for the whole week.
  const {level,seed}=globalThis.CT.Daily.pick(new Date(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate(),12));
  return {code:`${year}-W${String(week).padStart(2,'0')}`,level,seed};
}

function open(kind,code,prior){
  if(kind!=='weekly'&&kind!=='practice')throw Error('Unbekannter Schießstand.');
  if(prior?.kind!==kind)prior=null;
  const task=kind==='weekly'?weekly(code||prior?.code):{code:'',level:'tavern',seed:117997};
  if(prior?.code!==task.code)prior=null;
  const last=prior?.shot??prior?.last;
  const state={kind,code:task.code,best:prior?.best??0,tries:prior?.tries??0,...(last?{last}:{})};
  const config={mode:'trick',scheme:'artillery',level:task.level,seed:task.seed,players:2,catsPerTeam:1,bots:1,
    hp:100,turnTime:60,retreat:0,crateRate:0,tideRule:'draw',sky:'day',weather:'clear',
    lastAttempt:last??(kind==='practice'?{pitch:.35}:undefined)};
  return {state,config};
}

// Read the completed result without incrementing it once per rendered frame.
function status(state,sim){
  const {shot,landing,damage}=sim.arena;
  const done=sim.turn.phase==='over'&&!!shot,score=done?damage:0;
  return {...state,score,best:Math.max(state.best,score),tries:state.tries+Number(done),
    ...(shot?{shot:{...shot,...(landing?{landing:landing.slice()}:{}),score}}:{})};
}
module.exports={open,status,weekly};
