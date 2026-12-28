import {definePlugin, callable} from "@decky/api";
import {ButtonItem, SliderField, ToggleField, PanelSection, PanelSectionRow, Router} from "@decky/ui";
import {useEffect, useState} from "react";

type State = {eco?:boolean,cpuCap?:number,gpuCap?:number,boost?:boolean|null,paused?:boolean,watts?:number, base?:number, ready?:boolean, clock?:string, busy?:string, owner?:string, error?:string};
const sync = callable<[number, boolean, boolean, boolean, boolean, number, number],State>("sync_budget");
type Caps={cpu:number,gpu:number};
const cpus=[1600,1829,1969,2327,2560,3200];
const gpus=[1250,1375,1500,1625,1750,1875,2000,2125];
const profiles=[
  {name:"ECO+",cpu:2327,gpu:1250},
  {name:"ECO",cpu:2560,gpu:1625},
  {name:"Balanced",cpu:2560,gpu:1875},
  {name:"Performance",cpu:3200,gpu:2125}
];
const encode=(v:Caps)=>v.cpu+"/"+v.gpu;
function decode(value:string|null):Caps|null{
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
let request: {app:number, watts:number|null,pause:boolean,eco:Caps|null}|null=null;
let confirmed=0;
let releaseNeeded=false, draftApp=0;
async function tick(){
  if(stopped)return;
  if(running){queued=true;return;}
  running=true;
  try {
    const current=game();
    const changed=id!==current.id;
    if(changed){
      request=null;
      confirmed=0;
      state={};
      id=current.id;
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
    eco=id?decode(localStorage.getItem(ecoKey(id))):null;
    if(draftApp!==id){draft=eco??profiles[1];draftApp=id;}
    const pending=request;
    request=null;
    const manual=!!pending && pending.app===id;
    const desired=manual?(pending!.watts??target):target;
    const pause=manual?pending!.pause:paused;
    const useEco=manual?pending!.eco:eco;
    const token=useEco?-3:pause?-2:desired;
    if(visible||token||previous!==token||manual){
      const before=draft;
      const result=await sync(useEco?0:desired,!!visible||manual,manual,!useEco&&pause,!!useEco,useEco?.cpu??2560,useEco?.gpu??1625);
      if(stopped)return;
      previous=result.error?-1:token;
      if(game().id!==id){queued=true;return;}
      if(result.eco||result.error||result.watts)state=result;
      if(result.error){confirmed=0;return;}
      if(useEco){
        confirmed=0;
        if(!result.eco||result.owner!=="host"||result.cpuCap!==useEco.cpu||result.gpuCap!==useEco.gpu){state={error:"HOST-Grenzen nicht bestätigt."};return;}
        if(manual){
          localStorage.setItem(ecoKey(id),encode(useEco));
          if(draft===before)draft=useEco;
        }
        eco=useEco;
        return;
      }
      if(manual){
        if(desired && result.watts!==desired){
          state={error:"Wattwert nicht bestätigt."}; confirmed=0;return;
        }
        if(pause && !result.paused){state={error:"BOOST-Aus nicht bestätigt."};return;}
        localStorage.removeItem(ecoKey(id));
        eco=null;
        if(pause)localStorage.setItem(pauseKey(id),"1");
        else localStorage.removeItem(pauseKey(id));
        paused=pause;
        if(desired)localStorage.setItem(key(id),String(desired));
        else localStorage.removeItem(key(id));
        target=desired;
      }
      if(result.watts)confirmed=target===result.watts?target:0;
    }
  }catch(e){previous=-1;confirmed=0;state={error:String(e)};}
  finally{
    running=false;
    visible?.();
    if(queued){queued=false;void tick();}
  }
}
function select(rendered:number,value:number|null,pause=false,useEco:Caps|null=null){
  if(!rendered||releaseNeeded||draftApp!==rendered||rendered!==id||game().id!==rendered){void tick();return;}
  request={app:rendered,watts:value,pause,eco:useEco};
  void tick();
}
function Panel(){
  const [,refresh]=useState(0);
  useEffect(()=>{visible=()=>refresh(n=>n+1);void tick();return ()=>{visible=null;};},[]);
  const selected=target;
  const rendered=releaseNeeded||draftApp!==id?0:id;
  return <PanelSection title="Spielprofil">
    <PanelSectionRow>
      <div style={{background:"#132633",borderRadius:8,padding:12,marginBottom:8}}>
        <div style={{fontWeight:600,overflowWrap:"anywhere"}}>{title||"Spiel wird erkannt …"}</div>
        <div style={{fontSize:26,fontWeight:700,color:"#74e7d2",margin:"5px 0"}}>{state.eco&&eco?nameOf(eco):state.boost===false?"Boost aus":state.watts?state.watts+" W Soll":"–"} <span style={{fontSize:12}}>{state.owner?.toUpperCase()}</span></div>
        {state.eco&&<div style={{fontSize:13}}>Max. CPU {state.cpuCap} MHz · GPU {state.gpuCap} MHz</div>}
        {state.watts&&<div style={{fontSize:13}}>{state.clock} MHz · {state.busy} % GPU</div>}
        <div style={{fontSize:12,marginTop:6,opacity:.85}}>Gespeichert {selected?selected+" W":"kein Wattwert"}{state.eco||state.owner==="host"?" · pausiert":state.base?" · vorher "+state.base+" W":""}</div>
        {eco&&!state.eco&&<div>Gespeichert · {nameOf(eco)} noch unbestätigt</div>}
        {state.error&&<div style={{color:"#ffcf89",fontSize:13,marginTop:6}}>{state.error}</div>}
        {state.ready===false&&<div>Oberon-Regelung inaktiv</div>}
      </div>
    </PanelSectionRow>
    <PanelSectionRow><div style={{fontSize:13,marginBottom:6}}>{id?"Auswahl gilt sofort und bei jedem Start dieses Spiels.":"Starte ein Spiel, um ein Profil zu wählen."}</div></PanelSectionRow>
    <PanelSectionRow><div style={{fontSize:13,color:"#74e7d2",marginTop:8}}>HOST · CPU / GPU in MHz</div></PanelSectionRow>
    {profiles.map(p=><PanelSectionRow key={p.name}>
      <ButtonItem layout="below" disabled={!rendered||paused} onClick={()=>select(rendered,null,false,p)}>
        {state.eco&&eco&&encode(p)===encode(eco)?"✓ ":""}{p.name} · {p.cpu} / {p.gpu}
      </ButtonItem>
    </PanelSectionRow>)}
    {eco&&<PanelSectionRow><ButtonItem layout="below" onClick={()=>select(rendered,null)}>
      {selected?"Zurück zu "+selected+" W":"HOST-Limits aufheben"}
    </ButtonItem></PanelSectionRow>}
    <PanelSectionRow><div style={{fontSize:13,opacity:.85,marginTop:6}}>{paused?"Für HOST zuerst BOOST-Sperre ausschalten.":"Eigene Obergrenzen · erst beim Übernehmen aktiv"}</div></PanelSectionRow>
    {(["cpu","gpu"] as const).map(kind=>{
      const steps=kind==="cpu"?cpus:gpus;
      return <PanelSectionRow key={kind}><SliderField label={kind.toUpperCase()+" · "+draft[kind]+" MHz"}
        value={steps.indexOf(draft[kind])} min={0} max={steps.length-1} step={1} notchCount={steps.length}
        notchTicksVisible showValue={false} disabled={!rendered||paused} onChange={v=>{
          if(rendered&&rendered===id&&Number.isInteger(v)&&steps[v]!==undefined){
            draft={...draft,[kind]:steps[v]};refresh(n=>n+1);
          }
        }}/></PanelSectionRow>;
    })}
    <PanelSectionRow><ButtonItem layout="below" disabled={!rendered||paused} onClick={()=>select(rendered,null,false,draft)}>Taktgrenzen übernehmen</ButtonItem></PanelSectionRow>
    <PanelSectionRow><div style={{fontSize:13,color:"#74e7d2",marginTop:12}}>BOOST · GPU-Budget</div></PanelSectionRow>
    {levels.map((w,i)=><PanelSectionRow key={w}>
      <ButtonItem layout="below" disabled={!rendered||state.ready===false||paused} onClick={()=>select(rendered,w)}>
        {confirmed===w&&state.owner==="boost"?"✓  ":""}{w} W · {["Sparsam","Leise","Ausgewogen","Leistung","Standard"][i]}
      </ButtonItem>
    </PanelSectionRow>)}
    <PanelSectionRow><ButtonItem layout="below" disabled={!rendered||(!selected&&!paused&&!eco&&!state.error)} onClick={()=>select(rendered,0)}>Profil entfernen</ButtonItem></PanelSectionRow>
    <PanelSectionRow><ToggleField label="BOOST sperren" checked={!eco&&paused}
      disabled={!rendered||!!eco||(!paused&&state.boost==null)} onChange={v=>select(rendered,null,v)}
      description="Nur für dieses Spiel. HOST übernimmt auch die GPU. Das Wattlimit kann entfallen und der Verbrauch steigen." /></PanelSectionRow>
    <PanelSectionRow><div style={{fontSize:12,opacity:.75}}>Das Budget ist der Sollwert für die GPU. Der Gesamtverbrauch der PS5 kann höher sein.</div></PanelSectionRow>
  </PanelSection>;
}
export default definePlugin(()=>{
  stopped=false;
  previous=-1;
  void tick();
  const timer=setInterval(tick,3000);
  return {name:"OberonWatt",titleView:<>OberonWatt</>,content:<Panel/>,
    icon:<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor"><path d="M14 1 4 14h7l-1 9 10-13h-7z"/></svg>,
    onDismount(){stopped=true;clearInterval(timer);void sync(0,false,false,false,false,2560,1625).catch(()=>{});}
  };
});
