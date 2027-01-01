import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const js=readFileSync(new URL('../dist/index.js',import.meta.url),'utf8');
const {AutoEco}=await import('data:text/javascript,'+encodeURIComponent(js.split('const manifest =')[0]+'export {AutoEco};'));
let a,t;
function begin(base=1,live=true){a=new AutoEco(base,60,live);t=0}
function step(fps=60,p95=1000/fps){ t+=3000;a.observe({fps,p95,stamp:t,source:'one'},t); }
function run(n,fps,p95){while(n--)step(fps,p95)}
function load(n,fps,gpuLoad,p95=1000/fps){
 while(n--){t+=3000;a.observe({fps,p95,gpuLoad,stamp:t,source:'one'},t)}
}
function check(cpu,gpu){assert.deepEqual(a.caps,{cpu,gpu})}
begin();run(3,85);check(2560,1625);assert.match(a.note,/3\/4/);
a.observe(a.last,t+1900);step(85);check(2560,1500);
run(2,50);check(2560,1625);run(9,85);check(2560,1625);assert.match(a.note,/3 s/);
assert.match(a.status(),/GPU gesperrt 3 s/);
step(85);check(2560,1500);
step(42);check(2560,1625);run(29,85);assert.equal(a.caps.gpu,1625);assert.match(a.status(),/GPU gesperrt 3 s/);
step(85);assert.equal(a.caps.gpu,1500);
begin();run(3);check(2560,1625);step(63);check(2560,1625);
run(5,63);check(2560,1500);run(8,60);check(2560,1500);
begin();step(47.9);check(2560,1750);
begin();step(48);check(2560,1625);
begin();run(3,60);run(2,55);check(2560,1750);
begin();load(9,63,99,17);check(2560,1625);load(1,63,99,17);check(2560,1500);
for(const value of [0,1,80,99,100,null,undefined]){
 begin(0);a.caps={cpu:2327,gpu:1750};load(4,79,value,13);check(2327,1625);
 begin();load(8,63,value);check(2560,1500);
 begin();load(8,70,value);check(2560,1500);
}
begin();run(6,63);step(58);check(2560,1625);step(58);check(2560,1625);step(63);check(2560,1500);
begin();run(3,58);run(5,63);check(2560,1625);step(63);check(2560,1500);
begin();run(6);step(58);step(50);check(2560,1625);step(50);check(2560,1750);
begin();run(10,85,19);check(2560,1625);
begin();run(3,85);a.observe({reason:"Log beendet"},t);assert.equal(a.recent.length,0);run(3,85);check(2560,1625);
begin(1,false);run(4,85);check(2560,1625);assert.match(a.note,/Empfehlung/);
begin(2);run(4,85);check(2560,1750);run(4,85);check(2560,1750);step(85);check(2560,1625);
begin();run(4,85);step(42);check(2560,1625);assert.match(a.note,/Zurück/);
begin();run(4,85);run(5,58,19);check(2560,1625);
begin();load(4,48,74);check(2560,1750);
begin();load(4,48,95);check(2560,1750);
begin();load(8,60,99);check(2560,1625);
begin(3);load(4,84,96,13.7);check(3200,1875);
begin(3);a.available([2560,3200],[1625,2000]);load(8,60,97);check(3200,2000);
begin();load(25,85,90);check(2327,1250);
begin();load(4,85,90);a.observe({stamp:10,source:"new",fps:85,p95:13},t+3000);check(2560,1625);
console.log("window OK")
