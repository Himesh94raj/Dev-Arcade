import {graph,stations,edges,search} from './graph.mjs';

const byId = id => document.getElementById(id);
const svg=byId('map'), from=byId('from'),to=byId('to'),play=byId('play'),step=byId('step'),reset=byId('reset');
const edgeLayer=new Map(),pathLayer=new Map(),nodeLayer=new Map(),checkboxes=new Map();
const byStation=new Map(stations.map(s=>[s.id,s]));
const details=document.querySelector('.closures');
const closed=new Set();
const fmt=v=>v===null?'No route':v+' min';
const title=id=>byStation.get(id).name;
const $text=(id,t)=>{byId(id).textContent=t;};
let algorithm='astar', result, frame=0, timer=null;
let results={};

const S='http://www.w3.org/2000/svg';
function el(tag,attrs={},owner=svg){
  const node=document.createElementNS(S,tag);
  for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
  owner.append(node);return node;
}
function mkText(value,attrs,owner){const t=el('text',attrs,owner);t.textContent=value;return t;}

function drawMap(){
  const defs=el('defs'),grid=el('pattern',{id:'atlas-grid',width:27,height:27,patternUnits:'userSpaceOnUse'},defs);
  el('path',{d:'M27 0H0V27',fill:'none',stroke:'#c6e4c326','stroke-width':'.7'},grid);
  el('rect',{width:750,height:520,fill:'#153e36'});
  el('path',{d:'M0 472 Q95 435 137 475 T267 496 Q323 470 380 514 L380 520 H0Z',fill:'#286053'});
  el('path',{d:'M0 464 Q92 424 146 467 T268 486 Q317 454 397 515',fill:'none',stroke:'#789d82','stroke-opacity':'.55','stroke-dasharray':'3 5'});
  el('rect',{width:750,height:520,fill:'url(#atlas-grid)'});
  for(const [x,y] of [[143,92],[190,149],[440,137],[568,67],[268,372],[565,387],[311,107],[583,165],[426,412],[53,378],[691,264],[70,76],[73,436]]){
    el('path',{d:`M${x} ${y-4}l5 7h-10Z`,fill:'#90af89','fill-opacity':'.5'});
  }
  mkText('JUNIPER / CAMPUS DISTRICT',{x:21,y:27,class:'annotation'});
  mkText('N ↑',{x:718,y:27,class:'annotation','text-anchor':'end'});
  mkText('SILVERWATER LAKE',{x:24,y:505,class:'annotation'});
  mkText('MAP 01    /    NOT TO SCALE',{x:724,y:505,class:'annotation','text-anchor':'end'});

  const paths=el('g',{'aria-hidden':true});
  for(const e of edges){
    const a=byStation.get(e.a),b=byStation.get(e.b);
    const coord={x1:a.x,y1:a.y,x2:b.x,y2:b.y};
    const hit=el('line',{...coord,class:'g-hit'},paths);
    const caption=el('title',{},hit);caption.textContent=title(e.a)+' to '+title(e.b)+' · '+e.minutes+' min';
    hit.addEventListener('click',()=>{if(details.open)toggleEdge(e.id);});
    edgeLayer.set(e.id,el('line',{...coord,class:'g-edge '+e.line},paths));
  }
  const selected=el('g',{'aria-hidden':true});
  for(const e of edges){
    const a=byStation.get(e.a),b=byStation.get(e.b);
    pathLayer.set(e.id,el('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,class:'g-path',visibility:'hidden'},selected));
  }
  const stops=el('g');
  for(const s of stations){
    const g=el('g',{class:'g-node',tabindex:0,role:'button','aria-label':'Set destination to '+s.name},stops);
    el('circle',{cx:s.x,cy:s.y,r:17,fill:'transparent'},g);
    el('circle',{cx:s.x,cy:s.y,r:6.5,class:'station-ring'},g);
    mkText(s.name,{x:s.x+s.dx,y:s.y+s.dy,'text-anchor':s.anchor},g);
    const choose=()=>{to.value=s.id;recalculate();};
    g.addEventListener('click',choose);
    g.addEventListener('keydown',e=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();choose();}
    });
    nodeLayer.set(s.id,g);
  }
}

function halt(){if(timer!==null)clearInterval(timer);timer=null;}
function render(){
  const n=result.frames.length, done=frame===n;
  const snap=result.frames[frame-1];
  const settled=new Set(snap?.settled??[]),frontier=new Set(snap?.frontier??[]),final=new Set(done?result.path:[]);
  for(const s of stations){
    const flags=['g-node',settled.has(s.id)?'settled':'',frontier.has(s.id)?'front':'',snap?.current===s.id?'current':'',from.value===s.id?'from':'',to.value===s.id?'to':'',final.has(s.id)?'final':''];
    nodeLayer.get(s.id).setAttribute('class',flags.filter(Boolean).join(' '));
  }
  for(const e of edges){
    edgeLayer.get(e.id).classList.toggle('closed',closed.has(e.id));
    pathLayer.get(e.id).setAttribute('visibility',done&&result.links.includes(e.id)?'visible':'hidden');
    checkboxes.get(e.id).checked=closed.has(e.id);
  }
  $text('closed-count',closed.size+' closed');
  byId('clear').disabled=!closed.size;
  $text('frame',done?(result.minutes===null?'No route found':'Fastest route found'):snap?'Exploring '+title(snap.current):'Ready to explore');
  $text('count',frame+' / '+n+' steps');
  step.disabled=done||timer!==null;
  reset.disabled=frame===0&&timer===null;
  play.textContent=timer!==null?'Ⅱ Pause':done?'↻ Replay search':'▶ Play search';
  const pct=Math.round(frame/n*100);
  byId('progress').style.width=pct+'%';
  document.querySelector('[role=progressbar]').setAttribute('aria-valuenow',pct);
}
function recalculate(){
  halt();frame=0;
  results={};
  for(const a of ['astar','dijkstra']) results[a]=search(graph,from.value,to.value,{algorithm:a,closed});
  result=results[algorithm];
  for(const a of document.querySelectorAll('[data-algo]')) a.setAttribute('aria-pressed',a.dataset.algo===algorithm);
  $text('algo-help',algorithm==='astar'?'A* uses distance to the destination as a lower-bound estimate and explores promising stops first.':'Dijkstra explores the lowest known travel cost first, without guessing where the destination is.');
  for(const [prefix,value] of [['d',results.dijkstra],['a',results.astar]]){
    $text(prefix+'-cost',fmt(value.minutes));
    $text(prefix+'-visited',value.visited+' of '+stations.length+' stops explored');
  }
  const saved=results.dijkstra.visited-results.astar.visited;
  $text('outcome',result.minutes===null?'No connection under these closures.':
    saved>0?'A* explored '+saved+' fewer '+(saved===1?'stop':'stops')+' for the same trip.':
    'Both algorithms explored the same number of stops.');
  $text('route',result.path.map(title).join(' → '));
  render();
}
function advance(){
  if(frame<result.frames.length)frame++;
  if(frame===result.frames.length)halt();
  render();
}
function playPause(){
  if(timer!==null){halt();render();return;}
  if(frame===result.frames.length)frame=0;
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){frame=result.frames.length;render();return;}
  timer=setInterval(advance,390);
  advance();
}
function toggleEdge(id){
  if(closed.has(id)) closed.delete(id);else closed.add(id);
  recalculate();
}

drawMap();
for(const s of stations){
  from.add(new Option(s.name,s.id));to.add(new Option(s.name,s.id));
}
from.value='west';to.value='east';
for(const e of edges){
  const row=document.createElement('label'),box=document.createElement('input');
  box.type='checkbox';row.append(box,document.createTextNode(title(e.a)+' ↔ '+title(e.b)+' · '+e.minutes+' min'));
  box.addEventListener('change',()=>toggleEdge(e.id));
  checkboxes.set(e.id,box);byId('links').append(row);
}
from.addEventListener('change',recalculate);to.addEventListener('change',recalculate);
byId('swap').addEventListener('click',()=>{
  const original=from.value;from.value=to.value;to.value=original;recalculate();
});
document.querySelectorAll('[data-algo]').forEach(b=>b.addEventListener('click',()=>{algorithm=b.dataset.algo;recalculate();}));
play.addEventListener('click',playPause);step.addEventListener('click',advance);
reset.addEventListener('click',()=>{halt();frame=0;render();});
details.addEventListener('toggle',()=>{
  svg.classList.toggle('closure-mode',details.open);
  $text('map-note',details.open?'Select a line to reopen or close it. Select a station to change the destination.':'Select any station on the map to make it your destination.');
});
byId('example').addEventListener('click',()=>{
  closed.clear();closed.add('e5');closed.add('e6');
  from.value='west';to.value='east';recalculate();
});
byId('clear').addEventListener('click',()=>{closed.clear();recalculate();});
document.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.target.closest?.('button,select,input,summary,a,[tabindex]'))return;
  if(e.key===' '){e.preventDefault();playPause();}
  if(e.key==='ArrowRight'&&timer===null&&frame<result.frames.length){e.preventDefault();advance();}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&timer!==null){halt();render();}});
recalculate();
