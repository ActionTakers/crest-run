import { chromium } from 'playwright-core';
import fs from 'fs';
export const IWER=fs.readFileSync(new URL('./node_modules/iwer/build/iwer.min.js', import.meta.url),'utf8');
export async function launch(){return chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--no-sandbox']});}
export async function newPage(b,{layers=false,iwer=true,extraInit='',vp={width:1100,height:640},log=[]}={}){
  const c=await b.newContext({viewport:vp});const p=await c.newPage();
  p.on('console',m=>log.push('C:'+m.type()+' '+m.text().slice(0,300)));p.on('pageerror',e=>log.push('PE '+e.message.slice(0,300)));
  c.on('response',r=>{if(r.status()>=400)log.push('HTTP '+r.status()+' '+r.url())});
  if(iwer) await p.addInitScript(IWER+`;window.__iwer=new IWER.XRDevice(IWER.metaQuest3);window.__iwer.installRuntime({forceInstall:true,polyfillLayers:${layers}});`);
  if(extraInit) await p.addInitScript(extraInit);
  return {c,p,log};
}
