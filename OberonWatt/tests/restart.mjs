// Treat storage as opaque. Drive the shipped UI and inspect only backend calls.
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
    return {eco,cpuCap,gpuCap,paused,watts:w||173,boost:!paused,owner:eco?"host":"boost"};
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
await load();
await click("173 W");
await click("Balanced");
await click("Automatisch regeln");
rows().find(r=>r.label?.startsWith("Ziel ·")).onChange(5);
await advance();
assert.deepEqual(starts(),[["start",3764200]]);
app=123;await advance();
assert(actions.some(([kind,id])=>kind==="stop"&&id===3764200));
assert(!button("Stoppen"));
await click("110 W");
actions.length=0;
app=3764200;await advance();
assert.deepEqual(first(),["host",2560,1875]);
assert.deepEqual(starts(),[["start",3764200]],"resume without opening overlay");
assert(actions.indexOf(first())<actions.indexOf(starts()[0]));
assert(!effective().some(([kind])=>kind==="watts"));
assert(button("Stoppen"));
assert(rows().some(r=>r.label==="Ziel · 50 FPS"));
actions.length=0;
app=123;await advance();
assert.deepEqual(first(),["watts",110]);
assert.deepEqual(starts(),[]);
app=0;await advance();
panel.onDismount();await wait();
actions.length=0;app=3764200;
await load();await advance();
assert.deepEqual(starts(),[["start",3764200]],"restored from storage after plugin reload");
assert.deepEqual(first(),["host",2560,1875]);
deny=true;await restart();assert.deepEqual(starts(),[]);assert(!effective().some(([kind])=>kind==="watts"));
deny=false;await advance();assert.deepEqual(starts(),[["start",3764200]]);
await click("Stoppen");
await restart();
assert.deepEqual(starts(),[]);
assert.deepEqual(first(),["host",2560,1875]);
await click("Nur beobachten");
await restart();
assert.deepEqual(starts(),[],"observation expires on exit");
assert.deepEqual(first(),["host",2560,1875]);
for(const [label,expected] of [["ECO+",["host",2327,1250]],["130 W",["watts",130]],["Maximum",["watts",173]],["Profil entfernen",undefined]]){
  await click("Balanced");await click("Automatisch regeln");
  await click(label);await restart();
  assert.deepEqual(starts(),[],label);
  assert.deepEqual(first(),expected,label);
}
// No preselected HOST profile required. Test the primary slider with advanced settings closed.
await click("Erweitert");
assert(!button("Balanced"));
const goal=()=>rows().find(r=>r.label?.startsWith("Ziel ·"));
assert.equal(goal().value,0);
actions.length=0;
goal().onChange(6);await wait();
assert.equal(goal().label,"Ziel · 60 FPS");
assert.equal(first()[0],"host");
assert.deepEqual(starts(),[["start",3764200]]);
await restart();
assert.equal(goal().value,6);
assert.deepEqual(starts(),[["start",3764200]]);
goal().onChange(0);await wait();
assert(actions.some(([kind,id])=>kind==="stop"&&id===3764200));
assert.equal(goal().value,0);
await restart();
assert.deepEqual(starts(),[]);
assert.equal(first(),undefined);
app=123;await advance();
goal().onChange(2);await wait();
assert.equal(goal().label,"Ziel · 40 FPS");
actions.length=0;
goal().onChange(0);await wait();
assert.deepEqual(first(),["watts",110],"Off restores the prior watt request");
// A permanent denial must neither loop nor discard the saved target.
deny="hard";actions.length=0;
goal().onChange(2);await wait();await advance(12);
assert.equal(effective().length,1);
assert.equal(goal().label,"Ziel · 40 FPS");
assert(JSON.stringify(panel.content.type()).includes("Regelung pausiert"));
deny=false;app=0;await advance();actions.length=0;
app=123;await advance();
assert.equal(goal().value,2);
assert.deepEqual(starts(),[["start",123]]);
panel.onDismount();
console.log("Auto-ECO restart, stop, observation, manual profiles and app isolation OK");
