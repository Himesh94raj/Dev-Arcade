import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Exercise the shipped entry module in a light DOM/Canvas stub. Real browser
// layout and keyboard accessibility still require a manual smoke test.
test('entry module launches, delivers a transmitter, pauses, and resumes', async () => {
  const html = readFileSync(new URL('./index.html',import.meta.url),'utf8');
  assert.match(html, /<script type="module" src="game.mjs"/);
  const ctx = new Proxy({}, {get:(obj,prop)=>prop in obj ? obj[prop] :
    prop==='createRadialGradient' ? ()=>({addColorStop(){}}) : ()=>{}});
  const ids = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(([,id])=>[id,{
    tagName: ['primary','inner','outer','pulse','pause','mute'].includes(id)?'BUTTON':'DIV',
    textContent: '', hidden:false, disabled:false, attrs:{}, handlers:{},
    classList:{toggle(){}},
    setAttribute(k,v){this.attrs[k]=v;}, getAttribute(k){return this.attrs[k];},
    addEventListener(k,v){this.handlers[k]=v;},
    querySelector(){return this._child||={};},
    focus(){document.activeElement=this;},
    getContext:()=>ctx, getBoundingClientRect:()=>({width:375,height:330}),
  }]));
  globalThis.document={activeElement:null,getElementById:id=>ids[id],addEventListener(){}};
  globalThis.window={matchMedia:()=>({matches:true}),addEventListener(){}};
  globalThis.ResizeObserver=class{observe(){}};
  globalThis.devicePixelRatio=1;
  const cache=new Map();
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)}});
  let raf;
  globalThis.requestAnimationFrame=(cb)=>{raf=cb;};
  await import('./game.mjs');
  assert.equal(ids.score.textContent,'00000');
  ids.primary.handlers.click();
  assert.equal(ids.overlay.hidden,true);
  assert.equal(ids.inner.disabled,false);
  for(let time=16;time<=1500;time+=16){raf(time);}
  assert.equal(ids.score.textContent,'00100');
  ids.pause.handlers.click();
  assert.equal(ids.overlay.hidden,false);
  assert.equal(ids.inner.disabled,true);
  const paused=ids.timer.textContent;
  raf(1600);raf(1700);
  assert.equal(ids.timer.textContent,paused);
  ids.primary.handlers.click();
  raf(1800);raf(1860);
  assert.equal(ids.overlay.hidden,true);
  assert.notEqual(ids.timer.textContent,paused);
});
