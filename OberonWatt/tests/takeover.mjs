// Exercise the shipped UI starting from a saved 173 W profile, without a prior HOST selection.
import assert from "node:assert/strict";
const app=1681430, saved=new Map([["oberonwatt.v1."+app,"173"]]), ops=[];
globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,String(v)),removeItem:k=>saved.delete(k)};
let tick;globalThis.setInterval=(cb,ms)=>{if(ms===3000)tick=cb;return 0};
globalThis.SP_JSX={jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})};
globalThis.SP_REACT={useState:()=>[0,()=>{}],useEffect:()=>{}};
globalThis.DFL={};
let gate,adopted=false; saved.set("oberonwatt.auto."+app,"fps");saved.set("oberonwatt.fps."+app,"48");
const api={
  control_meter:async(id,on)=>{ops.push(on?"start":"stop");return {ok:true}},
  sample_frames:async()=>({source:"gs-test",stamp:3000,fps:60,p95:16.67}),
  sync_budget:async(w,inspect,manual,paused,eco,cpuCap,gpuCap,temporary,adopt)=>{
    if(eco){
      if(!adopted){if(!adopt)return {existing:"2327/1250",error:"HOST bereits begrenzt · 2327/1250 MHz",retryable:false};assert.equal(adopt,"2327/1250");adopted=true;}
      ops.push("request");
      if(gate)await gate;
      ops.push("confirmed");
    }else ops.push(w);
    return {eco,cpuCap,gpuCap,paused,watts:w||173,boost:true,owner:eco?"host":"boost"};
  }
};
globalThis.window={SteamUIStore:{MainRunningApp:{appid:app,display_name:"Test"}},
  __DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit:{
    connect:()=>({_version:3,callable:name=>api[name]})
  }
};
const wait=()=>new Promise(resolve=>setImmediate(resolve));
const panel=(await import("../dist/index.js")).default();
const slider=()=>panel.content.type().props.children.flat(Infinity).filter(Boolean).map(r=>r.props.children.props).find(r=>r.label?.startsWith("Ziel ·"));
await wait();
const btn=s=>panel.content.type().props.children.flat(Infinity).filter(Boolean).map(r=>r.props.children.props).find(r=>r.children===s);
assert.equal(slider().value,4);
const key="HOST übernehmen · Automatik starten";
const stale=btn(key).onClick;
assert(!ops.includes("start"));
window.SteamUIStore.MainRunningApp={appid:123};
stale();await wait();assert(!adopted);
window.SteamUIStore.MainRunningApp={appid:app};
btn(key).onClick();await wait();
assert(adopted);assert(ops.includes("start"));
assert.equal(slider().value,4);
assert.equal(saved.get("oberonwatt.auto."+app),"fps");
assert(!btn(key));assert(btn("Für diese Sitzung pausieren"));
