const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
export const START_TIME = 43;
export const RINGS = [104, 150, 196];
export const RANKS = ['Cadet', 'Pilot', 'Ace', 'Nova'];
export const rankFor = (score) => RANKS[score >= 4200 ? 3 : score >= 2400 ? 2 : score >= 900 ? 1 : 0];

export function createRun(random = Math.random) {
  const run = {
    random, mode: 'running', angle: -Math.PI / 2, lane: 1, lanePosition: 1,
    time: START_TIME, hull: 3, score: 0, streak: 0, delivered: 0,
    encounters: 0, sector: 1, sparks: 0, charges: 1, pulse: 0,
    next: -Math.PI / 2 + 1.65, gates: [], events: []
  };
  refill(run);
  return run;
}

function refill(run) {
  while (run.gates.length < 5) {
    const id = run.encounters + run.gates.length + 1;
    const target = id === 1 ? 1 : id === 2 ? 0 : Math.floor(run.random() * RINGS.length);
    const other = [0, 1, 2].filter((lane) => lane !== target);
    const hazards = id < 3 ? [] : id % 5 === 0
      ? other : [other[Math.floor(run.random() * other.length)]];
    run.gates.push({id, angle: run.next, target, hazards});
    run.next += Math.max(.91, 1.27 - id * .005) + run.random() * .17;
  }
}

export function shift(run, direction) {
  if (run.mode !== 'running' || ![-1, 1].includes(direction)) return false;
  const next = clamp(run.lane + direction, 0, RINGS.length - 1);
  if (run.lane === next) return false;
  run.lane = next;
  return true;
}

export function pulse(run) {
  if (run.mode !== 'running' || run.charges < 1 || run.pulse > 0) return false;
  run.charges -= 1;
  run.pulse = 2.2;
  run.events.push({type: 'pulse', angle: run.angle, lane: run.lane});
  return true;
}

export function togglePause(run) {
  if (run.mode === 'running') run.mode = 'paused';
  else if (run.mode === 'paused') run.mode = 'running';
  return run.mode;
}

export function advance(run, dt) {
  if (run.mode !== 'running' || !Number.isFinite(dt) || dt <= 0) return;
  const activeDt = Math.min(dt, run.time);
  run.time = Math.max(0, run.time - dt);
  run.pulse = Math.max(0, run.pulse - activeDt);
  run.lanePosition += (run.lane - run.lanePosition) * (1 - Math.exp(-15 * activeDt));
  run.angle += (1.38 + Math.min(1.05, (run.sector - 1) * .13)) * activeDt;
  while (run.gates[0]?.angle <= run.angle) {
    const gate = run.gates.shift();
    run.encounters += 1;
    const landed = Math.abs(run.lanePosition - gate.target) < .31;
    const dangerLane = gate.hazards.find((lane) => Math.abs(run.lanePosition - lane) < .39);
    if (landed) {
      run.streak += 1;
      run.delivered += 1;
      const multiplier = 1 + Math.min(4, Math.floor((run.streak - 1) / 3));
      const value = 100 * multiplier + (run.pulse > 0 ? 50 : 0);
      run.score += value;
      run.time = Math.min(55, run.time + 1.3);
      run.sparks += 1;
      if (run.sparks === 4) { run.charges = Math.min(2, run.charges + 1); run.sparks = 0; }
      run.events.push({type: 'deliver', value, angle: gate.angle, lane: gate.target});
    } else if (dangerLane !== undefined && run.pulse === 0) {
      run.hull -= 1;
      run.streak = 0;
      run.events.push({type: 'hit', angle: gate.angle, lane: dangerLane});
      if (run.hull === 0) break;
    } else if (dangerLane !== undefined) {
      run.score += 60;
      run.events.push({type: 'shield', angle: gate.angle, lane: dangerLane});
    } else {
      run.streak = 0;
      run.events.push({type: 'miss', angle: gate.angle, lane: run.lane});
    }
    const nextSector = 1 + Math.floor(run.encounters / 8);
    if (nextSector !== run.sector) {
      run.sector = nextSector;
      run.events.push({type: 'sector', sector: nextSector});
    }
  }
  refill(run);
  if (run.hull === 0 || run.time <= 0) {
    run.mode = 'ended';
    run.events.push({type: 'ended'});
  }
}
