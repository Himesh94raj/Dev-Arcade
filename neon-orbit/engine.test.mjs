import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, advance, shift, pulse, togglePause, rankFor, START_TIME } from './engine.mjs';
const random=()=>.73;
function pass(run, lane=run.gates[0].target) {
  while (run.lane!==lane) shift(run, Math.sign(lane-run.lane));
  const id=run.gates[0].id;
  for(let i=0;run.mode==='running' && run.gates[0]?.id===id && i<120;i++) advance(run,.025);
  assert.equal(run.encounters,id,'gate resolves exactly once');
}
test('safe opening and first delivery increase score',()=>{
  const run=createRun(random); pass(run);
  assert.equal(run.score,100);assert.equal(run.delivered,1);assert.equal(run.streak,1);
  assert.ok(run.time>START_TIME-1);
  assert.equal(run.events.at(-1).type,'deliver');
});
test('ring changes are bounded, including invalid inputs',()=>{
  const run=createRun(random);
  assert.equal(shift(run,0),false);
  assert.equal(shift(run,-1),true);assert.equal(shift(run,-1),false);
  assert.equal(shift(run,1),true);assert.equal(shift(run,1),true);assert.equal(shift(run,1),false);
  assert.equal(run.lane,2);
});
test('debris costs a hull and breaks a streak',()=>{
  const run=createRun(random);pass(run);pass(run);pass(run,run.gates[0].hazards[0]);
  assert.equal(run.hull,2);assert.equal(run.streak,0);assert.equal(run.events.at(-1).type,'hit');
});
test('pulse spends a charge and blocks debris damage',()=>{
  const run=createRun(random);pass(run);pass(run);
  assert.equal(pulse(run),true);assert.equal(run.charges,0);assert.equal(pulse(run),false);
  pass(run,run.gates[0].hazards[0]);assert.equal(run.hull,3);assert.equal(run.events.at(-1).type,'shield');
});
test('streak multiplier, pulse recharge and increasing speed',()=>{
  const run=createRun(random);
  for(let i=0;i<8;i++)pass(run);
  assert.equal(run.score,1500);assert.equal(run.charges,2);assert.equal(run.sector,2);
  const prior=run.angle;advance(run,.1);assert.ok(run.angle-prior>.138);
  assert.ok(run.time<=55);assert.equal(rankFor(run.score),'Pilot');
});
test('pausing freezes time and inputs; timing out ends the run once',()=>{
  const run=createRun(random); togglePause(run);advance(run,.5);
  assert.equal(run.time,START_TIME);assert.equal(pulse(run),false);assert.equal(shift(run,1),false);
  togglePause(run);run.time=.2;advance(run,.3);advance(run,.5);
  assert.equal(run.mode,'ended');assert.equal(run.time,0);
  assert.equal(run.events.filter(e=>e.type==='ended').length,1);
});
