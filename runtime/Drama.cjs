'use strict';
/* Weight for the moment a turn is about: a calmer pace from the shot to the next turn, a short stop on the hit, slow
 * motion while the cat takes off, and a lens that leans in. Local presentation only. It stretches the ticks of a local match and never draws random numbers.
 * Online every seat has to compute the same ticks, so Host.cjs leaves the pace alone there. */
const FREEZE=6,SLOW=44,EASE=26;           // pictures of 1/60 s
const STOP=.05,CRAWL=.3;                  // share of the normal pace
const WATCH=.7,REVIEW=.5;                 // the same while an attack runs, and once all is quiet before the next turn
const LEAST=.55,REST=95,MOST=3;           // needed weight, pictures between two of them and how many a turn may have
const WATCHED=95,IDLE=60;                 // ticks to look at the last hit, then to decide about a run

class Drama {
  constructor(){this.left=0;this.since=REST;this.turn=null;this.count=0;this.lean=0;this.quiet=0;this.stirred=false;this.base=1;}
  // How much a hit is worth watching. 1 is about a direct hit with the rocket.
  static weight(e,cat) {
    const speed=cat?Math.hypot(cat.vx||0,cat.vy||0,cat.vz||0):0;
    return Math.min(1,(e.amount||0)/55)+Math.min(.7,speed/620)+(e.fatal||cat&&!cat.hp?.45:0);
  }
  // Pace of the next tick.
  pace() {
    const {left,base}=this;
    if(left<=0)return base;
    const past=FREEZE+SLOW+EASE-left;
    if(past<FREEZE)return STOP;
    if(left>EASE)return CRAWL;
    const u=1-left/EASE;
    return CRAWL+(base-CRAWL)*u*u*(3-2*u);
  }
  // After every tick with its events. busy: the player walks, aims or has the map open and needs the normal pace.
  note(sim,events,key,busy,calm) {
    if(key!==this.turn){this.turn=key;this.count=0;this.quiet=0;this.stirred=false;this.left=0;}
    if(this.left>0)this.left--;
    this.since++;
    this.base=1;
    if(busy){this.left=0;return;}
    if(calm||!['retreat','settle'].includes(sim.turn.phase))return;
    // Nobody steers and there is something to see: the whole attack runs slower, not only the hit.
    this.base=sim.turn.phase==='settle'&&sim._quiet?.()?REVIEW:WATCH;
    if(this.count>=MOST||this.since<REST)return;
    let best=0;
    for(const e of events)if(e.e==='dmg')best=Math.max(best,Drama.weight(e,sim.catById(e.catId)));
    // In a chain only the last blast gets the moment, or the slow part would hold up the next one.
    if(best<LEAST||sim.pendingBreaks?.length)return;
    this.left=FREEZE+SLOW+EASE;this.since=0;this.count++;
  }
  // The lens leans in quickly and lets go slowly.
  lens(steps) {
    const goal=this.left>EASE?1:0;
    this.lean+=(goal-this.lean)*(1-Math.exp(-steps/60*(goal?9:2.6)));
    return 1-.2*this.lean;
  }
  // Whoever has not moved after the last hit does not want to run. True once the rest of the retreat is only waiting.
  waits(sim,moving) {
    const {turn}=sim;
    if(turn.phase!=='retreat'){this.quiet=0;return false;}
    if(moving)this.stirred=true;
    const still=!this.stirred&&sim._quiet()&&!sim.objs.some(o=>o.kind==='proj'&&!o.dead)&&
      !sim.cats.some(c=>c.alive&&c.hurtT<WATCHED/60);
    this.quiet=still?this.quiet+1:0;
    return this.quiet>IDLE;
  }
}
module.exports={Drama};
