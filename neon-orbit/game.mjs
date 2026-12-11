import { START_TIME, RINGS, createRun, shift, pulse, togglePause, advance, rankFor } from './engine.mjs';

const $ = (id) => document.getElementById(id);
const canvas = $('screen'), cx = canvas.getContext('2d');
canvas.tabIndex = -1;
const palette = {cyan:'#75fbfb', orange:'#ff936f', violet:'#b497ff'};
const lanes = ['INNER', 'MID', 'OUTER'];
const tau = 2 * Math.PI;
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const read = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, String(value)); } catch {} };
let muted = read('neon-orbit/sound', 'off') === 'off';
let best = Math.max(0, Number(read('neon-orbit/best', '0')) || 0);
let run = null, audio = null, particles = [], flash = 0;
let viewW = 650, viewH = 535, dpr = 1;
let last = 0;
const stars = Array.from({length: 137}, (_, i) => {
  const fract = (n) => n - Math.floor(n);
  return [fract(Math.sin(9.735 * i + 4) * 4271), fract(Math.cos(4.67 * i + 2) * 5693), .4 + (i % 7) / 7, .17 + (i % 9) / 16];
});

function tone(kind) {
  if (muted) return;
  try {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return;
    audio ||= new Audio();
    if (audio.state === 'suspended') audio.resume().catch(() => {});
    const notes = {start:[355,530,710], shift:[210], deliver:[520,760], pulse:[160,660], hit:[118,67], end:[350,250,165], sector:[390,550,710]};
    for (const [i,hz] of (notes[kind] ?? []).entries()) {
      const osc = audio.createOscillator(), gain = audio.createGain(), t = audio.currentTime + i * .06;
      osc.type = kind === 'hit' ? 'triangle' : 'sine';
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(.001,t);
      gain.gain.exponentialRampToValueAtTime(kind === 'shift' ? .025 : .065,t+.014);
      gain.gain.exponentialRampToValueAtTime(.001,t+.125);
      osc.connect(gain); gain.connect(audio.destination);
      osc.start(t); osc.stop(t+.135);
    }
  } catch {}
}

function resize() {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  viewW = rect.width; viewH = rect.height; dpr = Math.min(2.5, devicePixelRatio || 1);
  canvas.width = Math.round(viewW*dpr); canvas.height = Math.round(viewH*dpr);
}
new ResizeObserver(resize).observe(canvas);

function setMute() {
  $('mute').textContent = muted ? 'Sound off' : 'Sound on';
  $('mute').setAttribute('aria-pressed', String(muted));
}
function stat(id, value) {
  const element = $(id);
  if (element.textContent !== value) element.textContent = value;
}
function say(text) { stat('flight-log', text); }
function hud() {
  const current = run ?? {score:0,time:START_TIME,hull:3,charges:1,sector:1,lane:1,pulse:0,gates:[]};
  stat('score', String(current.score).padStart(5, '0'));
  stat('timer', current.time.toFixed(1));
  $('timer').classList.toggle('low', current.time <= 10);
  stat('hull', '◆'.repeat(current.hull) + '◇'.repeat(3-current.hull));
  const hullLabel = current.hull + ' hull remaining';
  if ($('hull').getAttribute('aria-label') !== hullLabel) $('hull').setAttribute('aria-label', hullLabel);
  stat('best', String(best).padStart(5, '0'));
  stat('charges', String(current.charges));
  stat('sector', 'SECTOR ' + String(current.sector).padStart(2,'0'));
  const upcoming = current.gates[0];
  stat('next-ring', upcoming ? 'NEXT / ' + lanes[upcoming.target] : 'COURIER SYSTEM');
  const ready = run?.mode === 'running';
  $('inner').disabled = !ready || current.lane === 0;
  $('outer').disabled = !ready || current.lane === 2;
  $('pulse').disabled = !ready || current.charges < 1 || current.pulse > 0;
  $('pause').disabled = !run || run.mode === 'ended';
  $('pause').querySelector('span').textContent = run?.mode === 'paused' ? 'Resume' : 'Pause';
}
function title(code, titleHTML, copy, button, note) {
  stat('mission-code',code); $('mission-title').innerHTML = titleHTML;
  stat('mission-copy',copy); $('primary').innerHTML = button + ' <span aria-hidden="true">↗</span>';
  stat('mission-controls',note);
  $('overlay').hidden = false;
  $('primary').focus({preventScroll: true});
}
function start() {
  run = createRun();
  particles = []; flash = 0;
  $('overlay').hidden = true;
  canvas.focus({preventScroll: true});
  say('RUN ACTIVE / MATCH THE CYAN RING');
  tone('start');
  hud();
}
function pauseGame() {
  if (!run || run.mode === 'ended') return;
  if (togglePause(run) === 'paused') {
    title('RUN SUSPENDED','Hold<br><em>orbit.</em>','Your position and remaining time are saved until you resume.','Resume run','Press P or Esc to resume.');
    say('PAUSED / FLIGHT CONTROLS LOCKED');
  } else {
    $('overlay').hidden = true;
    canvas.focus({preventScroll: true});
    say('RUN ACTIVE / KEEP YOUR ORBIT');
  }
  hud();
}
function move(direction) { if (run && shift(run,direction)) { tone('shift'); hud(); } }
function boost() { if (run && pulse(run)) { hud(); } }
function burst(angle, lane, color, count) {
  if (reduced) return;
  const r = RINGS[lane];
  for (let i=0;i<count;i++) {
    const a=Math.random()*tau, speed=20+Math.random()*105;
    particles.push({x:Math.cos(angle)*r,y:Math.sin(angle)*r,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed,
      life:.45+Math.random()*.30,color,p:1+Math.random()*2});
  }
  if(particles.length > 210) particles.splice(0, particles.length-210);
}
function resolveEvents() {
  for (const event of run.events.splice(0)) {
    if (event.type === 'deliver') {
      burst(event.angle,event.lane,palette.cyan,24); tone('deliver');
      say('DELIVERY +' + event.value + ' / STREAK ' + run.streak);
    } else if (event.type === 'miss') {
      say('SIGNAL MISSED / TRACK THE NEXT RING');
    } else if (event.type === 'hit') {
      burst(event.angle,event.lane,palette.orange,30); flash = reduced ? 0 : .2; tone('hit');
      say('DEBRIS CONTACT / HULL ' + run.hull + ' OF 3');
    } else if (event.type === 'shield') {
      burst(event.angle,event.lane,palette.violet,15); tone('deliver');
      say('PULSE SHIELD +60 / DEBRIS CLEARED');
    } else if (event.type === 'pulse') {
      burst(event.angle,event.lane,palette.violet,23); tone('pulse');
      say('PULSE ACTIVE / TEMPORARY SHIELD');
    } else if (event.type === 'sector') {
      tone('sector'); say('SECTOR ' + run.sector + ' / ORBIT SPEED INCREASED');
    } else if (event.type === 'ended') {
      const record = run.score > best;
      if (record) { best = run.score; write('neon-orbit/best', best); }
      tone('end');
      title(record ? 'NEW PERSONAL BEST' : 'CONTRACT CLOSED','Run<br><em>complete.</em>',
        rankFor(run.score) + ' rank · ' + run.score.toLocaleString() + ' points · ' + run.delivered + ' deliveries',
        'Launch again', run.hull ? 'Time expired. Catch transmitters to extend the clock.' : 'Hull lost. Avoid orange debris or pulse before it reaches you.');
      say('RUN ENDED / CONTRACT ARCHIVED');
    }
  }
}
function path(points) {
  cx.beginPath();
  for (const [i,[x,y]] of points.entries()) i ? cx.lineTo(x,y) : cx.moveTo(x,y);
}
function circle(x,y,r) { cx.beginPath(); cx.arc(x,y,r,0,tau); }
function orbitArc(r,a,b) { cx.beginPath(); cx.arc(0,0,r,a,b); }
function fighter(r, angle, alpha, shield) {
  cx.save(); cx.rotate(angle); cx.translate(r,0); cx.rotate(Math.PI/2); cx.globalAlpha=alpha;
  if (shield) {
    circle(0,0,17); cx.strokeStyle=palette.violet; cx.lineWidth=2;
    cx.shadowColor=palette.violet; cx.shadowBlur=16; cx.stroke();
  }
  cx.shadowColor=palette.cyan; cx.shadowBlur=16; cx.strokeStyle=palette.cyan; cx.lineWidth=1.35;
  cx.fillStyle='#17374f';
  path([[14,0],[-9,7],[-4,0],[-9,-7],[14,0]]); cx.fill(); cx.stroke();
  cx.shadowBlur=0; cx.fillStyle='#e7ffff'; path([[8,0],[-3,2],[-1,0],[-3,-2],[8,0]]); cx.fill();
  cx.restore();
}
function gateMark(angle, lane, isHazard, opacity) {
  const r=RINGS[lane], c=isHazard?palette.orange:palette.cyan;
  cx.save(); cx.rotate(angle); cx.globalAlpha=opacity;
  cx.strokeStyle=c; cx.lineWidth=2; cx.shadowColor=c; cx.shadowBlur=isHazard?10:14;
  orbitArc(r,-.112,.112); cx.stroke();
  cx.translate(r,0); cx.lineWidth=1.6; cx.fillStyle=isHazard?'#7b3a2f':'#25555e';
  if(isHazard) {
    path([[0,-8],[7,6],[-7,6],[0,-8]]); cx.fill(); cx.stroke();
    cx.shadowBlur=0; cx.strokeStyle='#ffd6b2'; path([[0,-3],[0,2]]); cx.stroke();
  } else {
    path([[0,-8],[8,0],[0,8],[-8,0],[0,-8]]); cx.fill(); cx.stroke();
    cx.fillStyle='#efffff'; circle(0,0,2.2); cx.fill();
  }
  cx.restore();
}
function paint(t) {
  cx.setTransform(dpr,0,0,dpr,0,0);
  const bg=cx.createRadialGradient(viewW*.51,viewH*.52,5,viewW*.52,viewH*.55,Math.max(viewW,viewH)*.63);
  bg.addColorStop(0,'#141d3c'); bg.addColorStop(.61,'#0a132a'); bg.addColorStop(1,'#070d1d');
  cx.fillStyle=bg; cx.fillRect(0,0,viewW,viewH);
  for(const [x,y,size,alpha] of stars){
    cx.globalAlpha=alpha; cx.fillStyle='#a0c4f6';
    cx.fillRect(Math.round(x*viewW),Math.round(y*viewH),size,size);
  }
  cx.globalAlpha=1;
  const scale=Math.min(viewW/473,viewH/496,1.19);
  cx.save(); cx.translate(viewW/2,viewH/2); cx.scale(scale,scale);
  cx.strokeStyle='#37537a55'; cx.lineWidth=1;
  for(let i=0;i<48;i++){
    const a=i*tau/48, r=i%4===0?214:219;
    path([[Math.cos(a)*r,Math.sin(a)*r],[Math.cos(a)*224,Math.sin(a)*224]]); cx.stroke();
  }
  cx.strokeStyle='#516b9b2b'; cx.setLineDash([2,9]);
  path([[-220,0],[220,0]]); cx.stroke(); path([[0,-220],[0,220]]); cx.stroke();
  cx.setLineDash([]);
  const active=run?run.lanePosition:1;
  RINGS.forEach((radius,i)=>{
    cx.fillStyle='transparent'; circle(0,0,radius); cx.lineWidth=1.1;
    cx.strokeStyle=Math.abs(active-i)<.33?'#648aaa':'#3c577b99'; cx.stroke();
    cx.strokeStyle='#7dd5f029'; cx.lineWidth=4.4; cx.stroke();
  });
  const glow=cx.createRadialGradient(-13,-17,13,0,0,78);
  glow.addColorStop(0,'#4d5891'); glow.addColorStop(.48,'#172846'); glow.addColorStop(.85,'#101732'); glow.addColorStop(1,'#8f76bb00');
  cx.fillStyle=glow; circle(0,0,80); cx.fill();
  cx.save(); circle(0,0,60); cx.clip();
  for(let i=-5;i<6;i++){
    cx.strokeStyle=i%2?'#7692dd56':'#c08afe39'; cx.lineWidth=i%3===0?5:2.5;
    cx.beginPath(); cx.ellipse(7,i*12,80,15,.14,0,tau); cx.stroke();
  }
  cx.restore(); circle(0,0,60); cx.strokeStyle='#ada5ff7c'; cx.lineWidth=1.25; cx.stroke();
  cx.fillStyle='#d4daff'; cx.textAlign='center'; cx.font='700 10px ui-monospace,monospace'; cx.fillText('ORBITAL RELAY',0,-3);
  cx.fillStyle='#96acdd'; cx.font='600 8px ui-monospace,monospace'; cx.fillText(run ? 'STREAK / ' + run.streak : 'CHANNEL / 01',0,11);
  const gates=run?.gates ?? [{angle:.2,target:1,hazards:[2]},{angle:2.45,target:0,hazards:[1]},{angle:3.6,target:2,hazards:[0]}];
  for(let i=0;i<gates.length;i++){
    const g=gates[i];
    if(run && g.angle-run.angle>tau-.15) continue;
    const opacity=i===0 ? 1 : Math.max(.26,.65-i*.10);
    gateMark(g.angle,g.target,false,opacity);
    for(const h of g.hazards) gateMark(g.angle,h,true,opacity);
  }
  const a=run?.angle ?? (reduced?-Math.PI/2:t*.46);
  const r=RINGS[0]+(RINGS[1]-RINGS[0])*active;
  cx.lineCap='round';
  cx.strokeStyle=run?.pulse>0?'#ae94ffaa':'#59e1ef85'; cx.lineWidth=2.1;
  orbitArc(r,a-.35,a-.026); cx.stroke();
  cx.strokeStyle=run?.pulse>0?'#9f75ff3f':'#4be9fc30'; cx.lineWidth=7;
  orbitArc(r,a-.29,a-.095); cx.stroke();
  fighter(r,a,1,run?.pulse>0);
  for(const p of particles) {
    cx.globalAlpha=Math.min(1,p.life*2.2); cx.fillStyle=p.color;
    cx.fillRect(p.x,p.y,p.p,p.p);
  }
  cx.restore();
  if(!reduced && flash>0){cx.globalAlpha=Math.min(.3,flash); cx.fillStyle='#ff5c4a'; cx.fillRect(0,0,viewW,viewH);}
  cx.globalAlpha=1;
}
function frame(now) {
  if (!last) last=now;
  const dt=Math.min(.065,(now-last)/1000); last=now;
  if (run?.mode === 'running') { advance(run,dt); resolveEvents(); hud(); }
  if (run?.mode !== 'paused') {
    flash=Math.max(0,flash-dt);
    particles=particles.filter(p=>p.life-dt>0);
    particles.forEach(p=>{p.life-=dt; p.x+=p.vx*dt; p.y+=p.vy*dt;});
  }
  paint(now/1000);
  requestAnimationFrame(frame);
}
$('primary').addEventListener('click',()=>run?.mode==='paused'?pauseGame():start());
$('inner').addEventListener('click',()=>move(-1));
$('outer').addEventListener('click',()=>move(1));
$('pulse').addEventListener('click',boost);
$('pause').addEventListener('click',pauseGame);
$('mute').addEventListener('click',()=>{muted=!muted; write('neon-orbit/sound',muted?'off':'on'); setMute(); if(!muted)tone('shift');});
window.addEventListener('keydown',(event)=>{
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (!run || run.mode==='ended') {
    if (event.key==='Enter' && document.activeElement?.tagName!=='BUTTON') { event.preventDefault(); start(); }
    return;
  }
  const key=event.key.toLowerCase();
  if(['p','escape','arrowup','arrowdown','w','s',' '].includes(key)) {
    if (key===' ' && document.activeElement?.tagName==='BUTTON') return;
    event.preventDefault();
    if(key==='p'||key==='escape')pauseGame();
    else if(key==='arrowup'||key==='w')move(-1);
    else if(key==='arrowdown'||key==='s')move(1);
    else boost();
  }
});
document.addEventListener('visibilitychange',()=>{if(document.hidden && run?.mode==='running')pauseGame();});
resize(); setMute(); hud(); requestAnimationFrame(frame);
