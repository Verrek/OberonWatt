import {t,message,languageLabel,cycleLanguage,detectLanguage} from "./lang";
import {AutoEco,targets,type Sample} from "./auto";
const sample=callable<[number],Sample>("sample_frames");
const fpsKey=(app:number)=>"oberonwatt.fps."+app;
let auto:AutoEco|null=null, goal=60;
import {definePlugin, callable} from "@decky/api";
import {ButtonItem, SliderField, ToggleField, PanelSection, PanelSectionRow, Router} from "@decky/ui";
import {useEffect, useState} from "react";

type State = {existing?:string,guard?:boolean,retryable?:boolean,cpuSteps?:number[],gpuSteps?:number[],eco?:boolean,cpuCap?:number,gpuCap?:number,boost?:boolean|null,paused?:boolean,watts?:number, base?:number, ready?:boolean, clock?:string, busy?:string, owner?:string, error?:string};
const sync = callable<[number, boolean, boolean, boolean, boolean, number, number, boolean?, string?],State>("sync_budget");
type Caps={cpu:number,gpu:number};
const cpus=[1600,1829,1969,2327,2560,3200,3500];
const gpus=[1250,1375,1500,1625,1750,1875,2000,2125];
const profiles=[
  {name:"ECO+",cpu:2327,gpu:1250},
  {name:"ECO",cpu:2560,gpu:1625},
  {name:"Balanced",cpu:2560,gpu:1875},
  {name:"Performance",cpu:3200,gpu:2000}
];
const encode=(v:Caps)=>v.cpu+"/"+v.gpu;
function decode(value:string|null):Caps|null{
  if(value==="3500/2000" && localStorage.getItem(ecoKey(id)+".custom")!=="1")return profiles[3];
  if(value==="1")return profiles[1];
  if(!value)return null;
  const [cpu,gpu]=value.split("/").map(Number);
  return cpus.includes(cpu)&&gpus.includes(gpu)&&encode({cpu,gpu})===value?{cpu,gpu}:null;
}
const nameOf=(v:Caps)=>profiles.find(p=>encode(p)===encode(v))?.name??"Individuell";
let paused=false, eco:Caps|null=null, draft:Caps=profiles[1];
const ecoKey=(id:number)=>"oberonwatt.eco."+id;
const pauseKey=(id:number)=>"oberonwatt.pause."+id;
const levels=[90,110,130,150,173];
const key=(id:number)=>"oberonwatt.v1."+id;
let id=0, title="", target=0, previous=-1, running=false, stopped=false, queued=false;
let visible: null|(()=>void)=null;
let state:State={};
function game(){
  const store=window.SteamUIStore ?? Router;
  const app=store?.MainRunningApp;
  const n=Number(app?.appid ?? store?.MainRunningAppID ?? 0);
  return {id:Number.isSafeInteger(n)&&n>0&&n!==769&&n!==4294967295?n:0,name:app?.display_name};
}
let request: {adopt?:string,app:number, watts:number|null,pause:boolean,eco:Caps|null}|null=null;
let confirmed=0;
let releaseNeeded=false, draftApp=0;
const meterControl=callable<[number,boolean],{ok?:boolean,error?:string}>("control_meter");
let capture:AutoEco|null=null, captureApp=0, connected=false, startedAt=0, meterHint="";
async function reconcileMeter(session:AutoEco|null, app:number){
  if(capture===session && (!session||captureApp===app))return;
  if(capture&&connected){
    try{meterHint=(await meterControl(captureApp,false)).error||"";}
    catch{meterHint="Aufnahmestopp unbestätigt.";}
  }
  capture=null;
  connected=false;
  if(!session||session!==auto||stopped||game().id!==app)return;
  capture=session;
  captureApp=app;
  meterHint="";
  try{
    const reply=await meterControl(app,true);
    connected=!!reply.ok;
    meterHint=reply.error||"";
  }catch{meterHint="Messdienst nicht erreichbar.";}
  startedAt=performance.now();
  if(stopped && connected)await reconcileMeter(null,0);
}
function meterReading(r:Sample):Sample{
  if(!r.reason||!(/^(Letztes Log|Warte auf aktuelles|Log ohne neue)/.test(r.reason)))return r;
  const age=performance.now()-startedAt;
  if(!connected&&meterHint)return {...r,reason:meterHint};
  if(connected&&age<9000)return {...r,reason:"Aufnahme angefordert · Warte auf Messdaten …"};
  if(connected&&r.reason.startsWith("Warte"))return {...r,reason:"Keine CSV · Messordner und Startoptionen prüfen."};
  return r;
}

const boostKey=(app:number)=>"oberonwatt.autoboost."+app;
const autoKey=(app:number)=>"oberonwatt.auto."+app;
let sessionPaused=false;
let resumeBase=-1, expanded=false, wanted=false, fixed:Caps|null=null;
let suspended=false, reconnectAt=0, generation=0, applying=false;
function baseFor(profile:Caps|null){
  const found=profiles.findIndex(p=>profile&&encode(profile)===encode(p));
  return found<0?1:found;
}
function newSession(base:number,live:boolean){
  const next=new AutoEco(base,goal,live);
  next.allowBoost=localStorage.getItem(boostKey(id))==="1";
  next.loadMemory(id);
  return next;
}
let profileError="";
const readRails=callable<[],{GFX?:number,CPU?:number}>("read_rails");
let railsBusy=false, railsText="", railsEpoch=0, nextRails=0;
let power={at:-Infinity,cpu:0,gpu:0};
function resetRails(){
  power={at:-Infinity,cpu:0,gpu:0};
  railsEpoch++;
  railsText="";
  nextRails=0;
}
async function pollRails(){
  const now=performance.now();
  if(stopped||(!visible&&!auto?.live)||railsBusy||now<nextRails)return;
  const epoch=railsEpoch;
  nextRails=now+1000;
  railsBusy=true;
  let text="Keine Sensorwerte";
  try{
    const r=await readRails();
    if(epoch===railsEpoch&&!stopped)power={at:now,cpu:r.CPU??0,gpu:r.GFX??0};
    const fmt=(n?:number)=>typeof n==="number"&&Number.isFinite(n)&&n>0?n.toFixed(1)+" W":"–";
    const cpu=fmt(r.CPU),gpu=fmt(r.GFX);
    if(cpu!=="–"||gpu!=="–")text="CPU "+cpu+" · GPU "+gpu;
  }catch{
    if(epoch===railsEpoch)power.at=-Infinity;
    // An unavailable sensor must never leave the old value on screen.
  }finally{
    railsBusy=false;
    if(epoch===railsEpoch&&!stopped&&visible&&text!==railsText){
      railsText=text;
      visible();
    }
  }
}
const sampleFast=callable<[number],Sample & {control?:Sample}>("sample_fast");
let preview:{session:AutoEco,reading:Sample,at:number,revision:number}|undefined;
let readingFast=false;
type LogRow=(string|number)[];
const saveTrace=callable<[number,LogRow[]],string>("save_trace");
let trace:LogRow[]=[],origin=0,logStatus="",saving=false,lastSample=-Infinity;
function record(event:string,r?:Sample,caps?:Caps,rpc=0,reason=""){
  if(!id)return;
  const now=performance.now();
  if(event==="sample"||event==="missing"){
    if(now-lastSample<400)return;
    lastSample=now;
  }
  if(!trace.length)origin=now;
  const value=(n?:number)=>typeof n==="number"&&Number.isFinite(n)&&n>=0?Math.round(n*100)/100:0;
  const watts=now-power.at<=3250?power:undefined;
  trace.push([value(now-origin),event,goal,value(r?.fps),value(r?.p95),value(state.cpuCap),value(state.gpuCap),
    value(caps?.cpu),value(caps?.gpu),Number(state.owner==="boost"),value(rpc),
    value(watts?.cpu),value(watts?.gpu),String(reason||r?.reason||"").replace(/[\x00-\x1f]/g," ").slice(0,180)]);
  if(trace.length>960)trace.shift();
}
async function fastTick(){
  const session=auto, app=id;
  if(stopped||!session||session!==capture||!connected||!app||suspended||
     readingFast||app!==game().id||(!visible&&(!session.live||session.boostSince!==null))||
     (session.last&&!session.last.source.startsWith("gs-")))return;
  const revision=session.revision, caps=session.caps, start=performance.now();
  readingFast=true;
  try{
    const r=await sampleFast(app);
    const now=performance.now();
    if(stopped||app!==id||app!==game().id||auto!==session||session!==capture||
       revision!==session.revision||session.caps!==caps||request||now-start>240)return;
    const valid=!r.reason&&r.source?.startsWith("gs-")&&Number.isSafeInteger(r.stamp)&&
      r.stamp>=0&&(!session.fastSource||session.fastSource===r.source)&&r.fps>=10&&r.fps<=500&&Number.isFinite(r.fps)&&Number.isFinite(r.p95)&&r.p95>0&&r.p95<=200;
    preview=valid&&visible?{session,reading:r,at:now,revision}:undefined;
    if(r.control&&!running&&state.owner==="host"&&state.eco&&
       state.cpuCap===caps.cpu&&state.gpuCap===caps.gpu&&session.accelerate(r.control,now)){
      record("up",r.control,session.caps,0,session.note+session.locks(now));
      void tick(true);
    }else{
      record(r.control&&!r.control.reason?"sample":"missing",r.control);
      // Give a pending short-window recovery priority over another saving step.
      if(valid&&!running&&session.returnSteps&&session.fastSource&&!session.shortCount&&
         (!session.last||now-session.at>=2750)&&now>=session.freshAfter&&now<=session.returnUntil)
        void tick();
      visible?.();
    }
  }catch{if(session===auto&&!stopped){preview=undefined;visible?.();}}
  finally{readingFast=false;}
}
async function tick(fast=false){
  if(stopped)return;
  if(running){queued=true;return;}
  running=true;
  try {
    const current=game();
    const changed=id!==current.id;
    if(changed){
      trace=[];logStatus="";lastSample=-Infinity;sessionPaused=false;resetRails();auto=null;
      request=null;
      confirmed=0;
      state={};
      generation++;suspended=false;wanted=false;fixed=null;reconnectAt=0;id=current.id;profileError="";resumeBase=-1;meterHint="";
      draftApp=0;target=0;paused=false;eco=null;draft=profiles[1];
      visible?.();
    }
    title=id?(current.name||"App "+id):"Kein Spiel aktiv";
    if(changed && previous!==0)releaseNeeded=true;
    if(releaseNeeded){
      const release=await sync(0,false,false,false,false,2560,1625);
      if(release.error){state=release;return;}
      previous=0;
      releaseNeeded=false;
      if(stopped||game().id!==id){queued=true;return;}
    }
    const saved=id?Number(localStorage.getItem(key(id))):0;
    target=levels.includes(saved)?saved:0;
    paused=!!id && localStorage.getItem(pauseKey(id))==="1";
    fixed=id?decode(localStorage.getItem(ecoKey(id))):null;
    const mode=id?localStorage.getItem(autoKey(id)):null;
    wanted=!!id&&!paused&&(mode==="fps"||!!fixed&&mode===encode(fixed)&&profiles.some(p=>encode(p)===mode));
    eco=wanted&&!sessionPaused?profiles[baseFor(fixed)]:fixed;
    if(draftApp!==id){
      goal=Number(localStorage.getItem(fpsKey(id)));
      if(!targets.includes(goal))goal=60;
      // Arm once per launch. Never infer consent from an old FPS target.
      resumeBase=wanted?baseFor(fixed):-1;
      draft=eco??profiles[1];draftApp=id;
    }
    const revisionAtStart=generation;
    const pending=request;
    request=null;
    const adopt=pending?.app===id?pending.adopt:undefined;
    const manual=!!pending && pending.app===id&&!adopt;
    applying=manual||!!adopt;
    const desired=manual?(pending!.watts??target):target;
    const pause=manual?pending!.pause:paused;
    let useEco=manual?pending!.eco:eco;
    if(manual || !eco || !auto || paused || encode(eco)!==encode(profiles[auto.base]))auto=null;
    const session=auto;
    let measured:{sample:Sample,power:typeof power,revision:number}|undefined;
    if(capture!==session)await reconcileMeter(session,id);
    if(stopped)return;
    if(session!==auto||game().id!==id){queued=true;return;}
    if(suspended&&!manual)return;
    if(session&&fast)useEco=session.caps;
    else if(session){
      const revision=session.revision;
      let reading:Sample & {reconnect?:boolean};
      try{reading=await sample(id);}
      catch{reading={reason:"Messdienst nicht erreichbar"} as Sample;}
      if(stopped)return;
      if(session!==auto||request||game().id!==id){queued=true;return;}
      if((reading.reconnect||!connected)&&performance.now()>=reconnectAt){
        reconnectAt=performance.now()+12000;
        try{
          const reply=await meterControl(id,true);
          connected=!!reply.ok;meterHint=reply.error||"";
        }catch{connected=false;}
        if(stopped||session!==auto||request||game().id!==id){queued=true;return;}
      }
      const fresh=revision===session.revision&&performance.now()>=session.freshAfter;
      session.activeBoost=state.owner==="boost";session.available(state.cpuSteps,state.gpuSteps);
      if(fresh){
        const current=meterReading(reading);
        const before=session.caps;
        const prior=session.last;
        session.observe(current,performance.now());
        if(session.last===current&&prior!==current&&session.caps===before&&state.owner==="host"&&state.eco&&
           state.cpuCap===before.cpu&&state.gpuCap===before.gpu)
          measured={sample:current,power:{...power},revision};
        record(reading.reason?"missing":"slow",reading,session.caps,0,reading.reason||
          (prior===session.last?"Messfenster überlappt":session.note+session.locks(performance.now())));
        if(reading.reason)preview=undefined;
      }
      useEco=session.caps;
    }
    if(session && session.boostSince!==null){
      const fwAt=performance.now();
      const fw=await sync(173,true,false,false,false,2560,1625,true);
      if(stopped)return;
      if(game().id!==id||session!==auto||request||session.boostSince===null){queued=true;return;}
      if(fw.error||fw.watts!==173||fw.boost!==true){
        profileError=fw.error||"BOOST nicht verfügbar";
        record("error",undefined,undefined,performance.now()-fwAt,profileError);
        session.leaveBoost(performance.now());
        if(fw.guard){
          profileError="";state=fw;auto=null;confirmed=0;
          suspended=fw.retryable!==true;
          resumeBase=suspended?-1:baseFor(fixed);
          return;
        }
        if(fw.retryable===false){
          suspended=true;auto=null;resumeBase=-1;state=fw;return;
        }
      }else{
        state=fw;record("boost",undefined,undefined,performance.now()-fwAt);
        confirmed=0;
        session.note=fw.owner==="boost"?"BOOST aktiv":"BOOST angefordert";
        return;
      }
    }
    const token=useEco?-3:pause?-2:desired;
    if(visible||token||previous!==token||manual){
      const before=draft;
      if(adopt&&(!useEco||game().id!==id||generation!==revisionAtStart)){queued=true;return;}
      const sent=performance.now();
      const change=useEco&&(useEco.cpu!==state.cpuCap||useEco.gpu!==state.gpuCap);
      if(change)record("request",undefined,useEco??undefined);
      const result=adopt&&useEco?await sync(0,true,false,false,true,useEco.cpu,useEco.gpu,false,adopt):await sync(useEco?0:desired,!!visible||manual,manual,!useEco&&pause,!!useEco,useEco?.cpu??2560,useEco?.gpu??1625);
      if(stopped)return;
      previous=result.error?-1:token;
      if(game().id!==id){queued=true;return;}
      if(!manual&&generation!==revisionAtStart){queued=true;return;}
      if(result.eco||result.error||result.watts||manual||!token)state=result;
      if(result.error)record("error",undefined,useEco??undefined,performance.now()-sent,result.error);
      if(result.error){
        if(result.guard||result.existing)profileError="";
        if(wanted&&!sessionPaused){
          suspended=result.retryable===false;
          resumeBase=suspended?-1:baseFor(fixed);
        }
        if(manual&&useEco)profileError=encode(useEco)+" MHz · "+result.error;
        auto=null;confirmed=0;return;
      }
      if(useEco){
        confirmed=0;
        if(!result.eco||result.owner!=="host"||result.cpuCap!==useEco.cpu||result.gpuCap!==useEco.gpu){auto=null;suspended=wanted;state={error:"HOST-Grenzen nicht bestätigt."};record("error",undefined,useEco,performance.now()-sent,state.error);return;}
        if(change){
          const done=performance.now();
          record("confirmed",undefined,useEco,done-sent);
          if(session){
            session.powerAfter=done+500;
            session.efficiency.interrupt();
          }
          if(session&&session===auto&&(session.trial?.quick||session.trial?.baseline)){
            session.fastAfter=Math.max(session.fastAfter,done+500);
            session.freshAfter=Math.max(session.freshAfter,done+2500);
          }
        }
        if(manual){
          sessionPaused=false;wanted=false;localStorage.removeItem(autoKey(id));
          localStorage.setItem(ecoKey(id),encode(useEco));fixed=useEco;
          if(encode(useEco)==="3500/2000")localStorage.setItem(ecoKey(id)+".custom","1");
          if(draft===before)draft=useEco;
        }
        if(!session && !manual && !request && !auto && resumeBase>=0 &&
           encode(useEco)===encode(profiles[resumeBase]) &&
           wanted && !paused){
          // control_meter requires confirmed HOST limits. Reconcile on the next pass.
          profileError="";auto=newSession(resumeBase,true);
          // Learned pairs have already passed AutoEco grid validation.
          // Re-test deep limits in the new scene before using them again.
          const stable=[auto.efficiency.best?.pair,auto.memory].map(value=>{
            if(!value)return null;
            const [cpu,gpu]=value.split("/").map(Number);
            return {cpu:Math.max(cpu,2327),gpu:Math.max(gpu,1250)};
          }).find(pair=>
            pair&&pair.cpu>=2327&&pair.gpu>=1250&&result.cpuSteps?.includes(pair.cpu)&&result.gpuSteps?.includes(pair.gpu));
          if(stable&&result.cpuSteps?.includes(stable.cpu)&&result.gpuSteps?.includes(stable.gpu)){
            auto.caps=stable;
            auto.freshAfter=performance.now()+2500;
          }
          resumeBase=-1;
          queued=true;
        }
        if(!session)eco=useEco;
        else if(session===auto&&!request){
          if(!change&&measured&&measured.revision===session.revision)
            session.confirmedPower(measured.sample,measured.power,performance.now());
          session.remember(id);
        }
        return;
      }
      if(manual){
        if(desired && result.watts!==desired){
          state={error:"Wattwert nicht bestätigt."}; confirmed=0;return;
        }
        if(pause && !result.paused){state={error:"BOOST-Aus nicht bestätigt."};return;}
        sessionPaused=false;wanted=false;localStorage.removeItem(autoKey(id));
        if(pending!.watts===0){for(const fps of targets){localStorage.removeItem("oberonwatt.stable."+id+"."+fps);localStorage.removeItem("oberonwatt.eff."+id+"."+fps);localStorage.removeItem("oberonwatt.failed."+id+"."+fps);}localStorage.removeItem(fpsKey(id));localStorage.removeItem(boostKey(id));goal=60;}
        localStorage.removeItem(ecoKey(id));localStorage.removeItem(ecoKey(id)+".custom");
        eco=fixed=null;
        if(pause)localStorage.setItem(pauseKey(id),"1");
        else localStorage.removeItem(pauseKey(id));
        paused=pause;
        if(desired)localStorage.setItem(key(id),String(desired));
        else localStorage.removeItem(key(id));
        target=desired;
      }
      if(result.watts)confirmed=target===result.watts?target:0;
    }
  }catch(e){if(wanted&&!sessionPaused)resumeBase=baseFor(fixed);auto=null;previous=-1;confirmed=0;state={error:String(e)};record("error",undefined,undefined,0,state.error);}
  finally{
    applying=false;running=false;
    visible?.();
    if(queued){queued=false;void tick();}
  }
}
function select(rendered:number,value:number|null,pause=false,useEco:Caps|null=null){
  if(!rendered||releaseNeeded||draftApp!==rendered||rendered!==id||game().id!==rendered){void tick();return;}
  generation++;suspended=false;auto=null;
  resumeBase=-1;profileError="";request={app:rendered,watts:value,pause,eco:useEco};
  void tick();
}
function Panel(){
  const [,refresh]=useState(0);
  useEffect(()=>{void detectLanguage().then(()=>visible?.());visible=()=>refresh(n=>n+1);void tick();return ()=>{visible=null;preview=undefined;resetRails();};},[]);
  const boostOption={
    label:t("Auto-ECO · BOOST erlauben"),
    description:t("Pro Spiel · 173 W nach 6 s unter 95 % des Ziels bei maximalem HOST-Takt."),
    checked:!!id&&localStorage.getItem(boostKey(id))==="1",
    disabled:!id||paused||releaseNeeded,
    onChange:(v:boolean)=>{
      if(!rendered||rendered!==id||game().id!==id||paused)return;
      if(v)localStorage.setItem(boostKey(id),"1");else localStorage.removeItem(boostKey(id));
      if(auto){auto.allowBoost=v;if(!v&&auto.boostSince!==null){auto.leaveBoost(performance.now());void tick();}}
      refresh(n=>n+1);
    }
  };
  const selected=target;
  const base=profiles.findIndex(p=>eco && encode(p)===encode(eco));
  const shown=profiles.findIndex(p=>p.cpu===state.cpuCap&&p.gpu===state.gpuCap);
  const canStart=base>=0&&shown===base&&!!state.eco&&!paused;
  function start(live:boolean){
    if(!rendered||game().id!==rendered||rendered!==id||releaseNeeded||request||applying||suspended)return;
    resumeBase=-1;
    generation++;
    if(auto){
      auto=null;
      sessionPaused=false;wanted=false;localStorage.removeItem(autoKey(id));
    }
    else if(canStart && eco && encode(eco)===encode(profiles[base])){
      localStorage.setItem(fpsKey(id),String(goal));
      if(live){wanted=true;localStorage.setItem(autoKey(id),"fps");}
      else {sessionPaused=false;wanted=false;localStorage.removeItem(autoKey(id));}
      profileError="";auto=newSession(base,live);
    }
    refresh(n=>n+1);void tick();
  }
  const rendered=releaseNeeded||draftApp!==id?0:id;
  const enabled=wanted||!!auto;
  const reading=auto&&preview?.session===auto&&preview.revision===auto.revision&&
    performance.now()-preview.at<500?preview.reading:
    auto?.last&&!auto.last.source.startsWith("gs-")?auto.last:undefined;
  function choose(v:number){
    if(!rendered||rendered!==id||game().id!==id||releaseNeeded||paused||request||applying||
       !Number.isInteger(v)||v<0||v>targets.length)return;
    sessionPaused=false;
    if(v===0){
      if(!wanted&&!auto)return;
      generation++;suspended=false;wanted=false;auto=null;resumeBase=-1;profileError="";
      localStorage.removeItem(autoKey(id));
    }else{
      goal=targets[v-1];record("target");
      localStorage.setItem(fpsKey(id),String(goal));
      if(auto){const boosting=auto.boostSince!==null;auto.retarget(id,goal,performance.now());if(boosting)void tick();refresh(n=>n+1);return;}
      // Moving through intermediate targets must not consume HOST retries
      // or dismiss an outstanding protection / ownership error.
      if(wanted&&state.error&&(suspended||state.retryable===true)){
        refresh(n=>n+1);return;
      }
      generation++;suspended=false;wanted=true;resumeBase=baseFor(fixed);profileError="";
      localStorage.setItem(autoKey(id),"fps");
    }
    refresh(n=>n+1);void tick();
  }
  function toggleSession(){
    if(!rendered||game().id!==rendered||rendered!==id||request||applying||suspended||!wanted||(!auto?.live&&!sessionPaused))return;
    generation++;
    sessionPaused=!sessionPaused;
    auto=null;
    resumeBase=sessionPaused?-1:baseFor(fixed);
    refresh(n=>n+1);void tick();
  }
  const offer=state.existing;
  function recover(){
    if(!offer||offer!==state.existing||!rendered||rendered!==id||game().id!==id||
       request||running||applying||paused||!wanted||sessionPaused||auto)return;
    generation++;
    suspended=false;profileError="";resumeBase=baseFor(fixed);
    request={app:id,watts:null,pause:false,eco:null,adopt:offer};
    void tick();
  }
  const stats=auto?.stats;
  const status=state.guard&&state.retryable?t("Warte auf Freigabe"):(suspended||sessionPaused)?t("Regelung pausiert"):auto?(auto.live?t("Automatik"):t("Beobachtung")):wanted?t("Start ausstehend"):
    state.eco?t(profiles[shown]?.name??"Individuell"):state.watts?state.watts+t(" W Soll"):t("Aus");
  return <PanelSection title={t("Spielprofil")}>
    <PanelSectionRow><div style={{background:"#142833",borderRadius:8,padding:12,overflowWrap:"anywhere"}}>
      <div style={{fontWeight:600}}>{id?title:t("Kein Spiel aktiv")}</div>
      <div style={{fontSize:18,color:"#74e7d2",margin:"5px 0"}}>{status} {state.owner?.toUpperCase()}</div>
      {auto&&<div>{reading?reading.fps.toFixed(1)+" FPS · P95 "+reading.p95.toFixed(1)+" ms":t("FPS – · Warte auf Messung")}</div>}
      <div style={{fontSize:14,fontVariantNumeric:"tabular-nums",margin:"3px 0"}}>{railsText?t(railsText):"CPU – · GPU –"}</div>
      {state.eco&&<div style={{fontSize:13}}>Max. CPU {state.cpuCap} MHz · GPU {state.gpuCap} MHz</div>}
      {auto&&<div style={{fontSize:13,marginTop:5}}>{message(auto.note+auto.locks(performance.now()))}</div>}
      {id>0&&<div style={{fontSize:12,opacity:.8,marginTop:5}}>{t("Gespeichert · ")}{wanted?goal+" FPS":fixed?t(nameOf(fixed)):selected?selected+" W":t("Aus")}</div>}
      {paused&&<div>{t("Für HOST zuerst BOOST-Sperre ausschalten.")}</div>}
      {(state.error||profileError)&&<div style={{color:"#ffcf89"}}>{message(profileError||state.error||"")}</div>}
    </div></PanelSectionRow>
    {offer&&wanted&&!sessionPaused&&<PanelSectionRow><ButtonItem layout="below" disabled={!rendered||applying||!!request||paused}
      description={t("Nur ohne anderen Taktregler. Ersetzt die Grenzen. Bei Spielende gelten wieder 3500/2230 MHz.")}
      onClick={recover}>{t("HOST übernehmen · Automatik starten")}</ButtonItem></PanelSectionRow>}
    <PanelSectionRow><SliderField label={t("Ziel · ")+(enabled?goal+" FPS":t("Aus"))} min={0} max={targets.length}
      value={enabled?targets.indexOf(goal)+1:0} step={1} notchCount={targets.length+1} notchTicksVisible showValue={false}
      disabled={!rendered||paused||applying||!!request} onChange={choose}/></PanelSectionRow>
    <PanelSectionRow><div style={{fontSize:12,opacity:.85}}>{id?t("FPS-Limit in Steam einstellen."):t("Starte ein Spiel, um ein Profil zu wählen.")}</div></PanelSectionRow>
    {wanted&&(auto?.live||sessionPaused)&&<PanelSectionRow><ButtonItem layout="below" disabled={!rendered||suspended||applying||!!request} onClick={toggleSession}>{sessionPaused?t("Fortsetzen"):t("Für diese Sitzung pausieren")}</ButtonItem></PanelSectionRow>}
    <PanelSectionRow><ButtonItem layout="below" onClick={()=>{expanded=!expanded;refresh(n=>n+1);}}>{expanded?"▾ ":"▸ "}{t("Erweitert")}</ButtonItem></PanelSectionRow>
    {expanded&&[
    auto?.live&&<PanelSectionRow key="eff"><div style={{fontSize:13}}>{auto.efficiency.best?
      t("Sparsamer Start · ")+auto.efficiency.best.pair+" MHz · "+auto.efficiency.best.w.toFixed(1)+" W":
      t("Messfenster · ")+auto.efficiency.count+"/6"}<br/>{t("Gemessene Taktpaare · ")}{auto.efficiency.profiles}</div></PanelSectionRow>,
    auto?.live&&auto.efficiency.profiles>0&&<PanelSectionRow key="clear-eff"><ButtonItem layout="below" onClick={()=>{
      if(!auto?.live||id!==rendered||game().id!==id||auto.stats!==stats)return;
      auto.efficiency.forget();refresh(n=>n+1);
    }}>{t("Verbrauchsdaten für dieses Ziel löschen")}</ButtonItem></PanelSectionRow>,
    stats&&stats.count>0&&<PanelSectionRow key="stats"><div style={{fontSize:13}}>{t("Seit Regelstart")} · Ø {(stats.sum/stats.count).toFixed(1)} FPS<br/>{t("Ziel erreicht")} {Math.round(100*stats.met/stats.count)} % · BOOST {Math.round(100*stats.boost/stats.count)} %</div></PanelSectionRow>,
    id>0&&<PanelSectionRow key="trace"><ButtonItem layout="below" disabled={!trace.length||saving} onClick={async()=>{
      if(saving||!trace.length||!rendered||rendered!==id||game().id!==id)return;
      const snapshot=trace;
      saving=true;logStatus="";refresh(n=>n+1);
      let file="";
      try{file=await saveTrace(id,trace.slice());}catch{}
      saving=false;
      if(snapshot===trace)logStatus=file?"~/Downloads/"+file:t("Export fehlgeschlagen");
      visible?.();
    }}>{t("Diagnose als CSV speichern")}</ButtonItem></PanelSectionRow>,
    logStatus&&<PanelSectionRow key="logfile"><div style={{fontSize:12,overflowWrap:"anywhere"}}>{logStatus}</div></PanelSectionRow>,
    <PanelSectionRow key="advanced-0"><ToggleField {...boostOption}/></PanelSectionRow>,
    <PanelSectionRow key="advanced-1"><div style={{fontSize:13}}>App {id||"–"} · {auto?(auto.last?.source.startsWith("gs-")?"Gamescope · ":"")+message(auto.status()):message(meterHint)||t("HOST · Taktprofile")}</div></PanelSectionRow>,
    <PanelSectionRow key="advanced-2"><ButtonItem layout="below" disabled={!rendered||sessionPaused||suspended||(!auto&&!canStart)} onClick={()=>start(false)}>
      {auto?t("Stoppen · Startprofil laden"):t("Nur beobachten")}
    </ButtonItem></PanelSectionRow>,
    !auto&&<PanelSectionRow key="advanced-3"><ButtonItem layout="below" disabled={!rendered||sessionPaused||suspended||!canStart} onClick={()=>start(true)}>
      {t("Automatisch regeln")}
    </ButtonItem></PanelSectionRow>,
    <PanelSectionRow key="advanced-4"><div style={{fontSize:12,opacity:.8}}>{t("Festes Profil · CPU / GPU in MHz")}</div></PanelSectionRow>,
    ...profiles.map(p=><PanelSectionRow key={p.name}>
      <ButtonItem layout="below" disabled={!rendered||paused} onClick={()=>select(rendered,null,false,p)}>
        {!auto&&!wanted&&state.eco&&profiles[shown]===p?"✓ ":""}{p.name} · {p.cpu} / {p.gpu}
      </ButtonItem>
    </PanelSectionRow>),
    eco&&<PanelSectionRow key="advanced-5"><ButtonItem layout="below" onClick={()=>select(rendered,null)}>
      {selected?t("Zurück zu ")+selected+" W":t("HOST-Limits aufheben")}
    </ButtonItem></PanelSectionRow>,
    <PanelSectionRow key="advanced-6"><div style={{fontSize:13,opacity:.85,marginTop:6}}>{paused?t("Für HOST zuerst BOOST-Sperre ausschalten."):t("Eigene Obergrenzen · erst beim Übernehmen aktiv")}</div></PanelSectionRow>,
    ...(["cpu","gpu"] as const).map(kind=>{
      const steps=kind==="cpu"?cpus:gpus;
      return <PanelSectionRow key={kind}><SliderField label={kind.toUpperCase()+" · "+draft[kind]+" MHz"}
        value={steps.indexOf(draft[kind])} min={0} max={steps.length-1} step={1} notchCount={steps.length}
        notchTicksVisible showValue={false} disabled={!rendered||paused} onChange={v=>{
          if(rendered&&rendered===id&&Number.isInteger(v)&&steps[v]!==undefined){
            draft={...draft,[kind]:steps[v]};refresh(n=>n+1);
          }
        }}/></PanelSectionRow>;
    }),
    <PanelSectionRow key="advanced-7"><ButtonItem layout="below" disabled={!rendered||paused} onClick={()=>select(rendered,null,false,draft)}>{t("Taktgrenzen übernehmen")}</ButtonItem></PanelSectionRow>,
    <PanelSectionRow key="advanced-8"><div style={{fontSize:13,color:"#74e7d2",marginTop:12}}>{t("BOOST · GPU-Budget")}</div></PanelSectionRow>,
    ...levels.map((w,i)=><PanelSectionRow key={w}>
      <ButtonItem layout="below" disabled={!rendered||state.ready===false||paused} onClick={()=>select(rendered,w)}>
        {confirmed===w&&state.owner==="boost"?"✓  ":""}{w} W · {[t("Sparsam"),t("Leise"),t("Ausgewogen"),t("Leistung"),"Maximum · BOOST"][i]}
      </ButtonItem>
    </PanelSectionRow>),
    <PanelSectionRow key="advanced-9"><ButtonItem layout="below" disabled={!rendered||(!selected&&!paused&&!eco&&!state.error&&!wanted)} onClick={()=>select(rendered,0)}>{t("Profil entfernen")}</ButtonItem></PanelSectionRow>,
    <PanelSectionRow key="advanced-10"><ToggleField label={t("BOOST sperren")} checked={!eco&&paused}
      disabled={!rendered||!!eco||(!paused&&state.boost==null)} onChange={v=>select(rendered,null,v)}
      description={t("Nur für dieses Spiel. HOST übernimmt auch die GPU. Das Wattlimit kann entfallen und der Verbrauch steigen.")} /></PanelSectionRow>,
    <PanelSectionRow key="advanced-11"><div style={{fontSize:12,opacity:.75}}>{t("Das Budget ist der Sollwert für die GPU. Der Gesamtverbrauch der PS5 kann höher sein.")}</div></PanelSectionRow>,
    <PanelSectionRow key="advanced-12"><ButtonItem layout="below" onClick={()=>{cycleLanguage();refresh(n=>n+1);}}>{languageLabel()}</ButtonItem></PanelSectionRow>,
    ]}
  </PanelSection>;
}
export default definePlugin(()=>{
  sessionPaused=false;expanded=false;auto=null;stopped=false;draftApp=0;resumeBase=-1;
  previous=-1;
  void tick();
  let half=false;
  const quick=setInterval(()=>{
    if(visible)void pollRails();
    half=!half;
    if(visible||half)return fastTick();
  },250);
  const timer=setInterval(()=>{
    if(!visible&&auto?.live&&game().id===id)void pollRails();
    return tick();
  },3000);
  return {name:"OberonWatt",titleView:<>OberonWatt</>,content:<Panel/>,
    icon:<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor"><path d="M14 1 4 14h7l-1 9 10-13h-7z"/></svg>,
    onDismount(){stopped=true;resetRails();clearInterval(quick);clearInterval(timer);preview=undefined;void reconcileMeter(null,0);void sync(0,false,false,false,false,2560,1625).catch(()=>{});}
  };
});
