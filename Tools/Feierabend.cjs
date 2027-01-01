'use strict';
/* Opt-in prototype. Use FeierabendHost instead of Host in a local Node harness:
 * frame({init:{level:'hdorf',feierabend:true,...},...}). Normal game code never
 * imports this module. No online rooms, editor maps, replays or saved clips.
 * Run: runtime\node\node.exe --test Tools\Feierabend.test.cjs
 */
const {Host}=require('../runtime/Host.cjs');

function openGate(sim,events) {
  // Street entrance under the arch (Tools/Courtyards.js). Only take away the
  // leaf and its backing wall. Keep the floor, lintel and both piers intact.
  const [x,,z]=globalThis.CT.spread('hdorf').point([771,160,1267]);
  for(const dx of [-40,-20,0,20,40])for(const y of [185,202,220])for(const dz of [-19,0,19]){
    const cut={e:'carve',x:x+dx,y,z:z+dz,r:26};
    sim.terrain.carve(cut.x,y,cut.z,cut.r);
    events.push(cut);
  }
}

class FeierabendHost extends Host {
  frame(request,played=null){
    if(request.net||played||this.seat!==null||this.remote||this.match?.record)
      throw Error('Feierabend im Hof ist nur lokal spielbar.');
    this.english=request.uiEnglish===true;
    return super.frame(request);
  }
  init({feierabend,...cfg}={},quality){
    if(feierabend===true&&(cfg.level!=='hdorf'||cfg.story!=null||cfg.range||cfg.mission!=null||
       cfg.layout||cfg.mode!=null&&cfg.mode!=='classic'))
      throw Error('Feierabend im Hof braucht ein freies Spiel auf Hdorf.');
    super.init(cfg,quality);
    if(feierabend!==true)return;
    // The local replay reconstructs ordinary matches from input alone and
    // would silently restore a closed door. Leave it off for this experiment.
    this.killcam=null;
    const {match}=this,step=match.step.bind(match);
    let opened=false;
    match.step=input=>{
      if(match.record||this.seat!==null||this.remote)throw Error('Feierabend im Hof ist nur lokal spielbar.');
      const events=step(input);
      const turn=events.find(e=>e.e==='turn');
      if(turn?.round===2)events.push({e:'msg',text:this.english
        ?'Closing time · The street gate opens in round 3.'
        :'Feierabend im Hof · Das Tor zur Straße öffnet in Runde 3.'});
      if(turn?.round===3&&!opened){
        opened=true;
        openGate(match.sim,events);
        this.nextChart=0;
        events.push({e:'msg',text:this.english
          ?'Closing time · The street gate is open!'
          :'Feierabend im Hof · Das Tor zur Straße ist offen!'});
      }
      return events;
    };
  }
}
module.exports={FeierabendHost};
