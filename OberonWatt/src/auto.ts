export type Sample = {source:string, stamp:number, fps:number, p95:number, gpuLoad?:number|null, reason?:string};
export const targets = [30,40,45,48,50,60,90,120];
const cpuGrid=[800,1280,1600,1829,1969,2327,2560,3200];
const gpuGrid=[500,625,750,875,1000,1125,1250,1375,1500,1625,1750,1875,2000];
type Pair={cpu:number,gpu:number};
type Axis="cpu"|"gpu";
const starts:Pair[]=[{cpu:2327,gpu:1250},{cpu:2560,gpu:1625},{cpu:2560,gpu:1875},{cpu:3200,gpu:2000}];
type PowerPoint={at:number,cpu:number,gpu:number};
type Estimate={pair:string,w:number,fps:number,p95:number,time:number};
const median3=(a:number[])=>[...a].sort((x,y)=>x-y)[1];
// Two independent blocks of three accepted Gamescope windows per estimate.
// Never command clocks here. The selected pair is only a HOST startup hint.
class Efficiency {
  private key="";
  private points:{w:number,fps:number,p95:number}[]=[];
  private pair="";
  private stamp=-Infinity;
  private source="";
  private records:Estimate[]=[];
  best?:Estimate;
  private reference="";
  get profiles(){return this.records.length;}
  compareTo(pair:string){
    this.reference=pair;
    this.rank(false);
  }
  forget(){
    this.interrupt();
    this.records=[];
    this.rank();
  }
  get count(){return this.points.length;}
  interrupt(){
    this.points=[];this.pair="";this.source="";this.stamp=-Infinity;
  }
  load(app:number,goal:number){
    this.interrupt();
    this.reference="";
    this.key="oberonwatt.eff."+app+"."+goal;
    this.records=[];
    try{
      const data=JSON.parse(localStorage.getItem(this.key)||"[]");
      if(Array.isArray(data)&&data.length<=cpuGrid.length*gpuGrid.length){
        for(const x of data){
          if(x&&cpuGrid.some(c=>gpuGrid.some(g=>x.pair===c+"/"+g))&&
             [x.w,x.fps,x.p95,x.time].every(Number.isFinite)&&x.w>0&&x.w<=1000&&
             x.fps>=goal*.99&&x.fps<=500&&x.p95>0&&x.p95*goal<=1050&&
             !this.records.some(r=>r.pair===x.pair))this.records.push(x);
        }
      }
    }catch{}
    this.rank(false);
  }
  private rank(write=true){
    const now=Date.now();
    this.records=this.records.filter(x=>now>=x.time&&now-x.time<86400000);
    this.best=undefined;
    // A lower clock is not evidence of lower power. Compare similar delivery.
    for(const a of this.records){
      if(this.best&&a.w>=this.best.w)continue;
      if(this.records.some(b=>(!this.reference||b.pair===this.reference||a.pair===this.reference)&&a!==b&&Math.abs(a.fps-b.fps)<=.05*Math.min(a.fps,b.fps)&&
        a.p95<=b.p95*1.05&&b.w-a.w>=Math.max(2,.05*b.w)))this.best=a;
    }
    if(write&&this.key)try{localStorage.setItem(this.key,JSON.stringify(this.records));}catch{}
  }
  reject(pair:string){
    this.interrupt();
    if(this.records.some(x=>x.pair===pair)){
      this.records=this.records.filter(x=>x.pair!==pair);
      this.rank();
    }
  }
  accept(pair:string,s:Sample,goal:number,p:PowerPoint,now:number){
    if(!this.key||s.reason||!s.source?.startsWith("gs-")||s.fps<goal*.99||s.fps>500||
       s.p95<=0||s.p95*goal>1050||![s.fps,s.p95,p.at,p.cpu,p.gpu,now].every(Number.isFinite)||
       p.cpu<=0||p.gpu<=0||p.cpu>500||p.gpu>500||now<p.at||now-p.at>3250){
      this.interrupt();return;
    }
    if(this.pair!==pair||this.source!==s.source||p.at-this.stamp>5500)this.interrupt();
    if(p.at<=this.stamp)return;
    this.stamp=p.at;this.pair=pair;this.source=s.source;
    this.points.push({w:p.cpu+p.gpu,fps:s.fps,p95:s.p95});
    if(this.points.length<6)return;
    const block=(i:number)=>{
      const part=this.points.slice(i,i+3);
      return {w:median3(part.map(x=>x.w)),fps:median3(part.map(x=>x.fps)),p95:median3(part.map(x=>x.p95))};
    };
    const a=block(0),b=block(3);
    this.points=[];
    if(Math.max(a.w,b.w)>1.10*Math.min(a.w,b.w)||Math.max(a.fps,b.fps)>1.05*Math.min(a.fps,b.fps))return;
    const entry={pair,w:(a.w+b.w)/2,fps:(a.fps+b.fps)/2,p95:Math.max(a.p95,b.p95),time:Date.now()};
    this.records=this.records.filter(x=>x.pair!==pair);
    this.records.push(entry);
    this.rank();
  }
}
export class AutoEco {
  efficiency=new Efficiency();
  powerAfter=0;
  confirmedPower(s:Sample,p:PowerPoint,now:number){
    if(!this.live||this.trial||this.activeBoost||this.boostSince!==null||this.shortCount||
       p.at<this.powerAfter||this.last!==s){this.efficiency.interrupt();return;}
    this.efficiency.accept(this.caps.cpu+"/"+this.caps.gpu,s,this.goal,p,now);
  }
  caps:Pair;
  near=0;
  retryNear=0;
  gpuMisses=0;
  evaluation?:{axis:Axis,previous:Pair,fps:number,p95:number,near:boolean,n:number,sum:number,tail:number};
  stats={count:0,sum:0,met:0,boost:0};
  private app=0;
  private penalty="";
  private learnKey(){return "oberonwatt.failed."+this.app+"."+this.goal;}
  private learnFailure(axis:Axis){
    if(!this.app||!this.live)return;
    const value=axis+"/"+this.caps.cpu+"/"+this.caps.gpu;
    this.penalty=value;
    try{localStorage.setItem(this.learnKey(),JSON.stringify([value,Date.now()]));}catch{}
  }
  allowBoost=false;
  boostSince:number|null=null;
  lowSince:number|null=null;
  retryBoost=0;
  activeBoost=false;
  hostFPS=0;
  boostCount=0;
  boostSum=0;
  boostProbeAfter=0;
  leaveBoost(now:number){
    this.boostSince=this.lowSince=null;
    this.activeBoost=false;
    this.fastAfter=now+1000;
    this.retryBoost=now+30000;
    this.hold=now+15000;
    this.clearWindow();
    this.note="HOST erneut testen";
  }
  recent:boolean[]=[];
  reserve=0;
  bad=0;
  steady=0;
  smooth=0;
  onTarget=0;
  private tails:number[]=[];
  private anchor=0;
  last?:Sample;
  at=0;
  hold=0;
  start=0;
  note="Warte auf Messung";
  steps={cpu:cpuGrid.filter(v=>v>=2327),gpu:gpuGrid.filter(v=>v>=1250)};
  trial?:{axis:Axis,previous:Pair,until:number,quick?:boolean,baseline?:number};
  blocked={cpu:0,gpu:0};
  spare:boolean[]=[];
  lastFailure={cpu:-Infinity,gpu:-Infinity};
  quickRetry={cpu:false,gpu:false};
  retryAt(key:Axis){
    return this.blocked[key]-((this.reserve>=4 || (this.fastSource&&this.headroom>=6)) && this.quickRetry[key]?60000:0);
  }
  memory="";
  candidate="";
  constructor(public base:number, public goal:number, public live:boolean){
    this.caps=starts[base];
  }
  returnSteps=0;
  returnUntil=0;
  rushUntil=0;
  headroom=0;
  revision=0;
  freshAfter=0;
  retarget(app:number,next:number,now:number){
    if(next===this.goal||!targets.includes(next))return;
    const warm=this.boostSince===null&&this.fastSource;
    this.returnSteps=this.live&&next<this.goal?7:0;
    this.rushUntil=warm&&next>this.goal?now+6000:0;
    this.returnUntil=now+30000;
    if(this.boostSince!==null)this.leaveBoost(now);
    this.hostFPS=this.boostCount=this.boostSum=0;
    this.stats={count:0,sum:0,met:0,boost:0};
    this.retryNear=0;
    // Keep a confirmed Gamescope identity across a HOST target change.
    if(!warm){this.fastSource="";this.fastStamp=-1;}
    this.fastAfter=Math.max(this.fastAfter,now+500);
    this.revision++;
    this.gpuMisses=0;
    this.goal=next;
    this.boostProbeAfter=0;
    // Keep the capture, actual caps, boost permission and safety cooldowns.
    this.clearWindow();
    this.powerAfter=now;
    this.trial=this.last=undefined;
    this.at=this.start=this.hold=0;
    this.lowSince=null;
    this.candidate=this.memory="";
    this.loadMemory(app);
    this.note="Warte auf Messung";
    this.freshAfter=now+2500;
  }
  available(cpu?:number[],gpu?:number[]){
    if(Array.isArray(cpu))this.steps.cpu=cpuGrid.filter(v=>cpu.includes(v));
    if(Array.isArray(gpu))this.steps.gpu=gpuGrid.filter(v=>gpu.includes(v));
  }
  clearWindow(){
    this.efficiency.interrupt();
    this.resetShort();
    this.near=0;
    this.evaluation=undefined;
    this.recent=[];
    this.reserve=this.bad=this.steady=this.smooth=this.onTarget=0;
    this.spare=[];this.headroom=0;this.tails=[];this.anchor=0;
  }
  reset(note:string){
    this.returnSteps=this.rushUntil=0;
    this.gpuMisses=0;
    this.fastSource="";this.fastStamp=-1;
    this.clearWindow();
    if(this.boostSince!==null)this.leaveBoost(this.at);
    this.lowSince=null;
    this.at=this.start=0;
    this.candidate="";
    this.last=this.trial=undefined;
    this.note=note;
    this.caps=starts[this.base];
  }
  // Record only after sync confirmed the requested clocks. Never overwrite the fixed profile.
  remember(app:number){
    if(!this.live||!this.candidate)return;
    const value=this.candidate;
    this.candidate="";
    if(this.penalty.endsWith("/"+value)){
      this.penalty="";
      try{localStorage.removeItem(this.learnKey());}catch{}
    }
    if(this.memory===value)return;
    try{
      localStorage.setItem("oberonwatt.stable."+app+"."+this.goal,value);
      this.memory=value;
      this.efficiency.compareTo(value);
    }catch{}
  }
  loadMemory(app:number){
    this.app=app;
    this.efficiency.load(app,this.goal);
    this.penalty="";
    try{
      const [key,at]=JSON.parse(localStorage.getItem(this.learnKey())||"[]");
      if(typeof key==="string"&&Number.isSafeInteger(at)&&Date.now()>=at&&Date.now()-at<86400000)this.penalty=key;
    }catch{}
    try{
      const v=localStorage.getItem("oberonwatt.stable."+app+"."+this.goal);
      if(v&&cpuGrid.some(c=>gpuGrid.some(g=>v===c+"/"+g)))this.memory=v;
    }catch{}
    this.efficiency.compareTo(this.memory);
  }
  locks(now=this.at){
    return (["gpu","cpu"] as const).map(key=>{
      const seconds=Math.ceil((this.retryAt(key)-now)/1000);
      return seconds>0?" · "+key.toUpperCase()+" gesperrt "+seconds+" s":"";
    }).join("");
  }
  status(){
    const load=this.last?.gpuLoad;
    const countdown=this.locks();
    return this.note+countdown+(load?" · GPU "+Math.round(load)+" %":"")+
      (this.memory?" · Zuletzt stabil "+this.memory+" MHz":"");
  }
  observe(s:Sample, now:number){
    // A missed confirmation must never carry a candidate into a later tick.
    this.candidate="";
    if(s.reason || !s.source || !Number.isSafeInteger(s.stamp) || s.stamp<0 ||
       !Number.isFinite(s.fps)||s.fps<10||s.fps>500||!Number.isFinite(s.p95)||s.p95<=0||s.p95>200){
      this.reset(s.reason||"Messung pausiert");
      return;
    }
    if(this.last){
      const dt=now-this.at, elapsed=s.stamp-this.last.stamp;
      if(s.source===this.last.source && elapsed>=0 && dt>=0 && dt<2700)return;
      if(s.source!==this.last.source||dt>6500||elapsed<0||Math.abs(dt-elapsed)>1700){
        this.reset("Signalwechsel · zurück zum Startprofil");
        return;
      }
      if(elapsed<1800){this.reset("Keine neuen Bilder");return;}
    }
    if(!this.last)this.start=now;
    this.fastSource=s.source.startsWith("gs-")?s.source:"";
    this.fastStamp=s.stamp;
    this.last=s;
    this.at=now;
    const cost=s.p95*this.goal/1000;
    this.stats.count++;
    this.stats.sum+=s.fps;
    if(s.fps>=this.goal*.99)this.stats.met++;
    if(this.activeBoost)this.stats.boost++;
    const poor=s.fps<this.goal*.95 || cost>1.25;
    const good=s.fps>=this.goal*.99 && cost<1.09;
    const spare=s.fps>=this.goal*1.05 && s.p95<=Math.round(100000/this.goal)/100;
    // Only confirmed HOST maximum samples count toward the sustained deficit.
    if(this.boostSince!==null){
      this.reserve=spare?this.reserve+1:0;
      this.steady=good?this.steady+1:0;
      const elapsed=now-this.boostSince;
      if(this.activeBoost){
        this.boostCount++;
        this.boostSum+=s.fps;
      }
      // Discard an ineffective BOOST trial. A frame cap can conceal spare
      // capacity, so periodically recheck HOST even after a useful boost.
      const mean=this.boostSum/Math.max(1,this.boostCount);
      const ineffective=elapsed>=15000 && this.boostCount>=4 &&
        mean<this.goal*.99 && mean<this.hostFPS+this.goal*.03;
      const probe=elapsed>=15000 && this.steady>=4 && now>=this.boostProbeAfter;
      if(!this.allowBoost || (!this.activeBoost && elapsed>=12000) ||
          (elapsed>=15000 && this.reserve>=4) || ineffective || probe || elapsed>=90000){
        this.leaveBoost(now);
        if(ineffective)this.retryBoost=now+120000;
        if(probe)this.boostProbeAfter=now+120000;
      }else this.note=this.activeBoost?"BOOST aktiv":"BOOST angefordert";
      return;
    }
    // Compare two full windows after a regular upstep. Short emergency
    // windows and discontinuities discard the comparison.
    const ev=this.evaluation;
    if(ev){
      ev.sum+=s.fps;ev.tail+=s.p95;ev.n++;
      if(ev.n>=2){
        const useful=ev.sum/ev.n>=ev.fps+this.goal*.015 || ev.tail/ev.n<ev.p95*.96;
        if(ev.axis==="gpu")this.gpuMisses=useful?0:this.gpuMisses+1;
        else this.gpuMisses=0;
        this.evaluation=undefined;
        if(ev.near&&!useful&&!poor&&!good&&this.steps[ev.axis].includes(ev.previous[ev.axis])){
          this.caps=ev.previous;
          this.retryNear=now+60000;
          this.hold=now+15000;
          this.clearWindow();
          this.note="Kein Gewinn · zurück";
          return;
        }
      }
    }
    if(this.live && this.allowBoost && this.caps.cpu===3200 && this.caps.gpu===2000 &&
       now>=this.retryBoost && s.fps<this.goal*.95){
      if(this.lowSince===null){
        this.lowSince=now;
        this.hostFPS=s.fps;
      }else this.hostFPS=(this.hostFPS+s.fps)/2;
      const left=Math.ceil((6000-(now-this.lowSince))/1000);
      if(left>0){this.note="BOOST prüfen · "+left+" s";return;}
      this.efficiency.reject("3200/2000");
      this.boostSince=now;
      this.boostCount=this.boostSum=0;
      this.candidate="";
      this.clearWindow();
      this.note="BOOST angefordert";
      return;
    }
    this.lowSince=null;
    this.spare.push(spare);
    if(this.spare.length>8)this.spare.shift();
    const margin=this.spare.filter(Boolean).length;
    this.recent.push(good);
    if(this.recent.length>8)this.recent.shift();
    const count=this.recent.filter(Boolean).length;
    this.steady=good?this.steady+1:0;
    // At a limiter there is no measurable FPS surplus. Probe one axis
    // only after sustained smooth delivery, independent of GPU load.
    this.smooth=good && cost<=1.05?this.smooth+1:0;
    this.reserve=s.fps>=this.goal*1.2 && cost<=.90 ? this.reserve+1 : 0;
    this.headroom=s.fps>=this.goal*1.10&&cost<=1?this.headroom+1:0;
    // A flat FPS signal can conceal spare capacity. Test one step, never infer a cap.
    const direct=this.live&&!!this.fastSource;
    // Retain the initial normalized P95 across consecutive GPU reductions.
    // A slowly worsening frame time must not become the next reference.
    const capped=direct&&s.fps>=this.goal*.99&&s.fps<=this.goal*1.01&&cost<=1.24;
    if(capped){
      this.tails.push(cost);
      if(this.tails.length>4)this.tails.shift();
    }else this.tails=[];
    this.onTarget=this.tails.length;
    const mean=this.tails.reduce((a,b)=>a+b,0)/Math.max(1,this.onTarget);
    const baseline=this.trial?.baseline;
    const needed=this.trial?.axis==="cpu"||this.caps.gpu<1250?4:2;
    const passing=baseline!==undefined&&this.onTarget>=needed&&mean<=baseline*1.08&&mean<=1.18;
    const startProbe=this.onTarget===4&&mean<=1.16;
    const follow=passing&&this.trial?.axis==="gpu"&&now>=this.trial.until;
    this.anchor=follow?baseline!:(startProbe?mean:0);
    const probe=direct&&(!!this.anchor||this.headroom>=4||
      (this.headroom>0&&this.spare.length>=6&&this.spare.slice(-6).every(Boolean)));
    this.bad=poor?this.bad+1:0;
    const delay=Math.ceil((this.hold-now)/1000);
    const ready=probe || this.reserve>=4 || (spare && this.spare.length===8 && margin>=6) || this.smooth>=10;
    const quickTrial=!!this.trial?.quick;
    const finished=this.trial && now>=this.trial.until;
    const failed=baseline!==undefined
      ? (!passing && this.headroom<needed)
      : (!good || (!quickTrial&&count<4));
    const revert=this.trial && (this.bad>=2 || s.fps<this.goal*.8 ||
      (finished && failed) || (baseline!==undefined && poor));
    if(finished&&!revert&&this.shortCount&&now-this.shortAt<850){this.note="FPS-Rückgang prüfen";return;}
    if(finished&&!revert)this.trial=undefined;
    if((this.steady>=8 || (finished && (passing || this.steady>=4))) && !this.trial)
      this.candidate=this.caps.cpu+"/"+this.caps.gpu;
    const emergency=s.fps<this.goal*.8;
    this.near=!this.trial&&!poor&&s.fps>=this.goal*.95&&s.fps<this.goal*.99?this.near+1:0;
    const narrow=this.near>=5&&now>=this.retryNear&&this.live;
    const up=emergency || this.bad>=2 || !!revert || narrow;
    const progress=baseline!==undefined?"Spartest prüfen":
      this.onTarget===4&&!startProbe?"Bildzeiten schwanken":this.onTarget?"Ziel stabil "+Math.min(4,this.onTarget)+"/4":
      direct&&this.headroom?"Reserve "+Math.min(4,this.headroom)+"/4":this.reserve>0?"Reserve "+Math.min(4,this.reserve)+"/4":spare?margin+"/8 Reserve · 6 nötig":good?"Ziel halten":"Reserve fehlt";
    this.note=poor?"Mehr Leistung prüfen · 1/2":progress+
      (delay>0?" · noch "+delay+" s":!good&&!capped?" · Ziel knapp":"");
    if(!up&&this.shortCount&&now-this.shortAt<850){this.note="FPS-Rückgang prüfen";return;}
    // A lower target opens a bounded series of probes, each evaluated
    // using a full, fresh 2.5 s sample. Never infer spare power from a cap.
    if(!good||now>this.returnUntil||(this.returnSteps<=3&&!this.headroom))this.returnSteps=0;
    if(this.returnSteps&&this.smooth&&s.source.startsWith("gs-")&&!up&&!this.trial&&delay<=0){
      this.change(now,false,false,undefined,false,true);
      return;
    }
    if(!emergency && !revert && now-this.start<5500){if(this.bad>=2)this.note="Messung läuft …";return;}
    if(!up && (!ready||delay>0||this.trial))return;
    this.change(now,up,!!revert,s,narrow);
  }
  // Short windows can only request a HOST increase or undo a trial.
  // Never count them towards a saving, memory or BOOST decision.
  fastSource="";
  fastStamp=-1;
  fastAfter=0;
  shortCount=0;
  shortAt=-1;
  shortStamp=-1;
  shortBand=0;
  resetShort(){
    this.shortCount=this.shortBand=0;
    this.shortAt=this.shortStamp=-1;
  }
  accelerate(s:Sample,now:number){
    if(!this.live||this.boostSince!==null||now<this.fastAfter||
       !this.fastSource||s.source!==this.fastSource||!Number.isSafeInteger(s.stamp)||
       s.reason||!Number.isFinite(s.fps)||s.fps<10||s.fps>=this.goal*.98||
       !Number.isFinite(s.p95)||s.p95<=0||s.p95>200){
      this.resetShort();return false;
    }
    if(s.stamp<=this.fastStamp)return false;
    this.fastStamp=s.stamp;
    const cost=s.p95*this.goal/1000;
    const severe=s.fps<this.goal*.8;
    const near=s.fps>=this.goal*.95;
    if(cost<=(severe?1.10:near?1.015:1.04)||(near&&now<this.retryNear)){
      this.resetShort();return false;
    }
    const band=severe?1:near?5:2;
    const age=now-this.shortAt,span=s.stamp-this.shortStamp;
    if(band!==this.shortBand||age>850||span>850)this.resetShort();
    // An open panel polls every 250 ms. Do not double-count overlapping windows.
    if(this.shortCount&&(age<400||span<400))return false;
    this.shortAt=now;this.shortStamp=s.stamp;this.shortBand=band;
    if(++this.shortCount<band)return false;
    this.resetShort();
    const beforeTrial=!!this.trial, before=this.caps, priorNote=this.note;
    if(!severe&&this.evaluation?.axis==="gpu"){
      const ev=this.evaluation;
      this.gpuMisses=s.fps<ev.fps+this.goal*.015&&s.p95>=ev.p95*.96?this.gpuMisses+1:0;
    }
    this.change(now,true,!!this.trial,severe?undefined:s,near);
    if(before===this.caps){this.note=priorNote;return false;}
    this.candidate="";
    this.last=undefined;
    this.lowSince=null;
    this.at=now;
    this.start=0;
    this.freshAfter=now+2500;
    // Shorten recovery only for a deliberate large target increase.
    this.fastAfter=now+(severe&&!(now<this.rushUntil&&s.fps<this.goal*.75&&!beforeTrial)?1000:500);
    return true;
  }
  private change(now:number,up:boolean,revert:boolean,s?:Sample,narrow=false,quick=false){
    if(up)this.returnSteps=0;
    const {cpu,gpu}=this.caps;
    // GPU utilization is telemetry only. Try the smaller GPU steps first.
    const cpuFirst=up?(this.gpuMisses>=2||cpu<2327&&gpu>=1250):(gpu<=1250&&cpu>2327);
    const order:Axis[]=cpuFirst?["cpu","gpu"]:["gpu","cpu"];
    const skipped:string[]=[];
    const direct=this.live&&!!this.fastSource;
    let next:Pair|undefined;
    let axis:Axis|undefined;
    if(revert&&this.trial){
      if(!this.steps[this.trial.axis].includes(this.trial.previous[this.trial.axis])){
        this.reset("Taktstufe fehlt · Startprofil");
        return;
      }
      axis=this.trial.axis;
      next=this.trial.previous;
    }else{
      for(const key of order){
        const grid=this.steps[key];
        const i=grid.indexOf(this.caps[key]);
        if(i<0){skipped.push(key.toUpperCase()+" · Takt nicht gemeldet");continue;}
        let v=grid[i+(up?1:-1)];
        const floor=key==="cpu"?2327:1250;
        // After a sustained loss, recover to the known ECO+ range one axis at a time.
        if(up&&!narrow&&this.caps[key]<floor&&grid.includes(floor))v=floor;
        if(v===undefined){skipped.push(key.toUpperCase()+" · "+(up?"Maximum":"Minimum"));continue;}
        if(!up){
          if(v<floor){
            const fullWindow=this.anchor&&this.onTarget===4||this.headroom>=4;
            const adjacent=key==="gpu"?gpu-v===125:cpuGrid.indexOf(cpu)-cpuGrid.indexOf(v)===1;
            if(!adjacent){skipped.push(key.toUpperCase()+" · Zwischenstufe fehlt");continue;}
            if(!direct||quick||!fullWindow){skipped.push(key.toUpperCase()+" · Reserve abwarten");continue;}
          }
          if(now<this.retryAt(key)){skipped.push(key.toUpperCase()+" · Testpause");continue;}
          const preferred=this.memory?this.memory.split("/").map(Number):null;
          const known=preferred?.[key==="cpu"?0:1];
          if(quick){
            if(key==="gpu"&&known&&v<known&&(!this.headroom||cpu>preferred![0])){skipped.push("GPU · Startwert prüfen");continue;}
            if(key==="cpu"&&(!known||v<known)){
              if(gpu!==1250||!this.headroom){skipped.push("CPU · Reserve abwarten");continue;}
              // Require two fresh long samples before an unlearned CPU probe.
              if(this.headroom<2)return;
            }
          }
          // Lowering the other axis must not bypass a failed combination.
          const pair={cpu,gpu,[key]:v};
          const repeat=direct?12:20;
          const [axisFailed,failedCpu,failedGpu]=this.penalty.split("/");
          const failed=key===axisFailed&&pair.cpu<=Number(failedCpu)&&pair.gpu<=Number(failedGpu);
          let surplus=0;
          for(let j=this.spare.length-1;j>=0&&this.spare[j];j--)surplus++;
          if(failed&&this.reserve<4&&this.smooth<repeat&&!(direct&&this.headroom>0&&surplus>=6)){
            const strong=direct&&this.headroom>0;
            skipped.push(key.toUpperCase()+" "+v+" MHz · Fehlversuch · "+
              (strong?"Reserve "+surplus+"/6":"stabil "+this.smooth+"/"+repeat));
            continue;
          }
          if((key==="cpu"&&cpu-v>640)||(key==="gpu"&&gpu-v>125)){
            skipped.push(key.toUpperCase()+" · Zwischenstufe fehlt");continue;
          }
          const need=direct?8:15;
          if(key==="cpu"&&cpu-v>300&&!quick&&this.reserve<4&&this.smooth<need&&
             !(this.anchor&&this.onTarget===4&&this.tails.every(x=>x<=1.16))){
            skipped.push("CPU · stabil "+this.smooth+"/"+need);continue;
          }
        }
        next={cpu,gpu,[key]:v};
        axis=key;
        break;
      }
    }
    if(!next||!axis){
      if(quick)this.returnSteps=0;
      this.note=up?"Ziel verfehlt · Auto-Maximum":
        cpu===this.steps.cpu[0]&&gpu===this.steps.gpu[0]?(cpu===2327&&gpu===1250?"ECO+ stabil":"Minimum stabil"):skipped.join(" · ")||"Ziel halten";
      return;
    }
    const label=axis.toUpperCase()+" "+next[axis]+" MHz";
    if(!this.live){this.note="Empfehlung · "+label+" testen";return;}
    if(up)this.efficiency.reject(cpu+"/"+gpu);
    if(!up)this.blocked[axis]=0;
    if(revert){
      this.learnFailure(axis);
      this.quickRetry[axis]=now-this.lastFailure[axis]>=120000;
      this.lastFailure[axis]=now;
      this.blocked[axis]=now+90000;
    }
    const baseline=!up&&!quick&&direct&&this.anchor?this.anchor:undefined;
    const dwell=!up&&(next.cpu<2327||next.gpu<1250)?11500:baseline?(axis==="gpu"?5500:11500):quick?(axis==="cpu"?5500:2500):direct&&axis==="gpu"&&(this.onTarget>=4||this.headroom>=4)?11500:15000;
    this.trial=up?undefined:{axis,previous:this.caps,until:now+dwell,quick,baseline};
    if(quick){
      this.returnSteps--;
      if(axis==="cpu")this.returnSteps=0;
    }
    this.hold=now+(up?30000:dwell);
    this.note=(revert?"Zurück · ":up?"Mehr Leistung · ":"Spartest · ")+label;
    this.fastAfter=now+(quick||baseline||next.cpu<2327||next.gpu<1250?500:1000);
    const previous=this.caps;
    this.caps=next;
    this.clearWindow();
    if(!up||revert||!s)this.gpuMisses=0;
    else{
      if(narrow)this.retryNear=now+30000;
      this.evaluation={axis,previous,fps:s.fps,p95:s.p95,near:narrow,n:0,sum:0,tail:0};
    }
  }
}
