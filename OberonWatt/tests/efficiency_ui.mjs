import assert from "node:assert/strict";
const saved=new Map(), actions=[];
let deny=false,now=0,tick,panel,boot=0,app=3764200;
globalThis.setInterval=cb=>{tick=cb;return 0};
globalThis.performance={now:()=>now};
globalThis.SP_JSX={jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})};
globalThis.SP_REACT={useState:()=>[0,()=>{}],useEffect:()=>{}};
globalThis.DFL={};
globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,String(v)),removeItem:k=>saved.delete(k)};
const api={
  control_meter:async(id,on)=>{actions.push([on?"start":"stop",id]);return {ok:true}},
  sample_frames:async id=>({source:"gs-test",stamp:now,fps:50,p95:20}),
  sync_budget:async(w,inspect,manual,paused,eco,cpuCap,gpuCap)=>{
    actions.push(eco?["host",cpuCap,gpuCap]:["watts",w]);
    if(eco&&deny)return {error:"HOST denied",retryable:deny!=="hard"};
    return {cpuSteps:[2327,2560,3200],gpuSteps:[1500,1625,1875],eco,cpuCap,gpuCap,paused,watts:w||173,boost:!paused,owner:eco?"host":"boost"};
  }
};
globalThis.window={SteamUIStore:{get MainRunningApp(){return app?{appid:app,display_name:"Test"}:undefined}},
  __DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit:{
    connect:()=>({_version:3,callable:name=>api[name]})
  }
};
const wait=()=>new Promise(resolve=>setImmediate(resolve));
async function load(){
  panel=(await import("../dist/index.js?boot="+(++boot))).default();
  await wait();
  await click("Erweitert");
}
async function advance(count=3){
  for(let i=0;i<count;i++){now+=3000;await tick();await wait()}
}
function rows(){return panel.content.type().props.children.flat(Infinity).filter(Boolean).map(r=>r.props.children.props)}
const button=text=>rows().find(p=>p.onClick&&[p.children].flat().join("").includes(text));
async function click(text){
  const b=button(text);
  assert(b&&!b.disabled,text);
  b.onClick();await wait();
}
const starts=()=>actions.filter(([kind])=>kind==="start");
const effective=()=>actions.filter(([kind,w])=>kind==="host"||(kind==="watts"&&w));
const first=()=>effective()[0];
const restart=async()=>{
  app=0;await advance(1);
  actions.length=0;app=3764200;await advance();
};
saved.set("oberonwatt.auto."+app,"fps");
saved.set("oberonwatt.fps."+app,"48");
saved.set("oberonwatt.stable."+app+".48","2560/1875");
saved.set("oberonwatt.eff."+app+".48",JSON.stringify(["2560/1500","2560/1875"].map((pair,i)=>({pair,w:i?70:55,fps:49,p95:20,time:Date.now()}))));
await load();
assert.deepEqual(effective().at(-1),["host",2560,1500]);
assert(JSON.stringify(rows()).includes("Sparsamer Start"));
await click("Verbrauchsdaten für dieses Ziel löschen");
assert.deepEqual(effective().at(-1),["host",2560,1500]);
await restart();
assert.deepEqual(effective().at(-1),["host",2560,1875]);
