// xr-entry-guard.mjs: Crest Run headset entry against an EMULATED Quest 3 (IWER 2.8.0, system Chrome, SwiftShader). BOX INDICATION,
// not a headset measurement. Needs: npm i iwer@2.8.0 playwright-core@1.63.0 (not repo dependencies), Chrome at /usr/bin/google-chrome.
// Scenarios: baseline (Hawk, Worldbearer, with and without the WebXR layers polyfill), a failing updateRenderState (session must end),
// a frame exception in the headset (picture must keep drawing), a headset that gives no frames (watchdog ends the session after 8 s).
import {launch,newPage} from './lib.mjs';
import fs from 'fs';
const base=process.env.BASE||'http://127.0.0.1:4601/index.html';   // serve the repo root first: python3 -m http.server 4601 --bind 127.0.0.1
const out={};const b=await launch();
async function run(name,{level='hawk',layers=false,init='',suffix='',after}){
  const log=[];const {p}=await newPage(b,{layers,extraInit:init,log});
  await p.goto(base+suffix,{waitUntil:'load'});
  await p.waitForFunction(()=>window.__ready,null,{timeout:300000});
  await p.evaluate((l)=>document.querySelector(`button[data-play=${l}]`).click(),level);
  await p.waitForFunction(()=>!document.getElementById('h-vr').classList.contains('hidden'),null,{timeout:120000});
  await p.waitForTimeout(800);
  await p.evaluate(()=>document.getElementById('h-vr').click());
  const snap=()=>p.evaluate(()=>{const G=window.__game,s=window.__iwer.activeSession;return {xrOn:G.xr.on,pres:G.stage.renderer.xr.isPresenting,sessionOpen:!!s&&!s.ended,frames:G.frames,draws:G.draws,toast:(document.getElementById('toast')||{}).textContent,steps:(G.xrDiag||{}).steps&&G.xrDiag.steps.map(x=>x.step).join(' > '),err:(G.xrDiag||{}).error,frameErrors:(G.xrDiag||{}).frameErrors||0,cue:G.stage.xrCue?G.stage.xrCue.mesh.visible:null}});
  await p.waitForTimeout(after?.wait||3500);
  const r1=await snap(); await p.waitForTimeout(1500); const r2=await snap();
  out[name]={r1,r2,drawsGrow:r2.draws>r1.draws,framesGrow:r2.frames>r1.frames,xrlog:log.filter(l=>l.includes('[xr]')).map(l=>l.slice(0,140)),pageErrors:log.filter(l=>l.startsWith('PE')||l.startsWith('HTTP'))};
  console.log(name,JSON.stringify(out[name],null,0));
  await p.context().close();
}
const faultUpdate=`window.__f=()=>{ if(window.XRSession&&!XRSession.prototype.__p){const o=XRSession.prototype.updateRenderState;XRSession.prototype.__p=1;XRSession.prototype.updateRenderState=function(){throw new DOMException('injected: render state refused','InvalidStateError')};}};__f();setInterval(__f,5);`;
const noFrames=`window.__nf=()=>{ if(window.XRSession&&!XRSession.prototype.__q){XRSession.prototype.__q=1;XRSession.prototype.requestAnimationFrame=function(){return 1};}};__nf();setInterval(__nf,5);`;
const frameFault=`window.addEventListener('load',()=>{setInterval(()=>{const G=window.__game;if(G&&G.xr&&G.xr.on&&!G.__ff){G.__ff=1;const u=G.stage.update.bind(G.stage);G.stage.update=function(){throw new Error('injected: update exploded')};}},20);});`;
await run('S1 baseline hawk',{});
await run('S1b baseline hawk layers',{layers:true});
await run('S2 baseline dragon layers',{level:'dragon',layers:true});
await run('S3 fault: updateRenderState throws',{init:faultUpdate});
await run('S3b fault with layers',{init:faultUpdate,layers:true});
await run('S4 frame exception in XR',{init:frameFault});
await run('S5 no XR frames (watchdog)',{init:noFrames,after:{wait:9500}});
await run('S6 xrdiag cue',{suffix:'?xrdiag=1',layers:true});
fs.writeFileSync('xr-entry-guard-result.json',JSON.stringify(out,null,1));
await b.close();
