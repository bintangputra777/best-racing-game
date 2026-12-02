// race.js - the race itself: grid, countdown, laps, sectors, positions and the
// finish. It steps every car (the player's input, or a Driver for each rival),
// resolves contacts, and reports events (beeps, lap crossings, the finish) for
// the sound engine and the HUD banners to react to.

import { Car, LIVERIES, collideCars, collideTyreStack } from './car.js';
import { Driver } from './ai.js';

export const TOTAL_LAPS = 4;
export const FIELD = [
  { name: 'YOU', skill: 0.995, lineBias: 0, reaction: 0.12 },
  { name: 'R. VANCE', skill: 0.962, lineBias: -7, reaction: 0.22 },
  { name: 'K. TANAKA', skill: 0.978, lineBias: 6, reaction: 0.3 },
  { name: 'L. MOREAU', skill: 0.938, lineBias: -12, reaction: 0.18 },
  { name: 'D. OKAFOR', skill: 0.952, lineBias: 11, reaction: 0.38 },
  { name: 'P. LINDQVIST', skill: 0.922, lineBias: -4, reaction: 0.27 },
];

const IDLE_INPUT = { throttle: 0, brake: 0, steer: 0, handbrake: false };

export class Race {
  constructor(track) {
    this.track = track;
    this.cars = FIELD.map((f, i) => new Car(i, f.name, LIVERIES[i], i === 0));
    this.drivers = FIELD.map((f) => new Driver(f.skill, f.lineBias, f.reaction));
    this.player = this.cars[0];
    this.demo = false; // true: a Driver also steers the player's car (attract mode)
    this.toGrid();
  }

  // Cars on their slots, engines off, waiting for the countdown.
  toGrid() {
    const slots = this.track.gridSlots();
    this.cars.forEach((car, i) => {
      const slot = slots[i];
      car.reset(slot.x, slot.y, slot.angle);
      const loc = this.track.locateAnywhere(slot.x, slot.y);
      car.sampleIndex = loc.index;
      car.lateral = loc.lateral;
      car.progress = loc.index - this.track.count; // grid sits before sample 0
      car.startDelay = this.drivers[i].reaction;
    });
    this.state = 'grid';
    this.countdownT = 3;
    this.beepsSent = 0;
    this.raceTime = 0;
    this.finishOrder = [];
    this.banner = null; // { text, until } for FINAL LAP / FINISH flashes
    this.updateStandings();
  }

  startCountdown() {
    if (this.state !== 'grid') this.toGrid();
    this.state = 'countdown';
    this.countdownT = 3;
    this.beepsSent = 0;
  }

  // Countdown lights lit right now (0..3 reds, 4 = green flash at GO).
  get lights() {
    if (this.state === 'countdown') return Math.min(3, Math.floor(3 - this.countdownT) + 1);
    if (this.state === 'racing' && this.raceTime < 0.9) return 4;
    return 0;
  }

  get countdownNumber() {
    return this.state === 'countdown' ? Math.ceil(this.countdownT) : 0;
  }

  step(dt, playerInput) {
    const events = [];
    if (this.state === 'countdown') {
      const before = Math.ceil(this.countdownT);
      this.countdownT -= dt;
      const after = Math.ceil(this.countdownT);
      if (after < before && after >= 1) events.push({ type: 'beep', n: after });
      if (this.countdownT <= 0) {
        this.state = 'racing';
        this.raceTime = 0;
        this.cars.forEach((car) => { car.lapStart = 0; });
        events.push({ type: 'go' });
      }
      return events;
    }
    if (this.state !== 'racing') return events;

    this.raceTime += dt;
    const playerProgress = this.player.progress;

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (car.finished) {
        car.step(dt, { throttle: 0.25, brake: 0, steer: 0, handbrake: false }, this.track);
        continue;
      }
      let input;
      if (i === 0 && !this.demo) {
        input = playerInput;
      } else {
        // Rubber band: rivals a long way behind the player find a little pace,
        // rivals far ahead give a little back. Capped at about 4 percent.
        const gap = (playerProgress - car.progress) * this.track.ds;
        const band = i === 0 ? 1 : 1 + Math.max(-0.03, Math.min(0.032, gap / 11000));
        input = this.drivers[i].drive(car, this.track, this.cars, band, this.raceTime);
      }
      if (this.raceTime < car.startDelay) input = IDLE_INPUT;
      car.step(dt, input, this.track);
    }

    // Contacts: car against car, car against tyre stack.
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        const hit = collideCars(this.cars[i], this.cars[j]);
        if (hit > 0.25) events.push({ type: 'scrape', strength: hit, car: this.cars[i] });
      }
      for (const stack of this.track.scenery.tyreStacks) {
        const hit = collideTyreStack(this.cars[i], stack);
        if (hit > 0.25) events.push({ type: 'scrape', strength: hit, car: this.cars[i] });
      }
    }

    for (const car of this.cars) this.updateLap(car, events);
    this.updateStandings();
    return events;
  }

  // Lap and sector bookkeeping for one car. A lap only counts after the car
  // has visited all four sectors in order, so cutting across the infield and
  // rejoining past the line earns nothing.
  updateLap(car, events) {
    if (car.finished) return;
    const n = this.track.count;
    const lapProgress = ((car.progress % n) + n) % n;
    const sector = Math.floor((lapProgress / n) * 4);
    if (sector === (car.sector + 1) % 4 || sector === car.sector) {
      car.sector = sector;
      if (sector > car.maxSector) car.maxSector = sector;
    }
    const lapsDone = Math.floor(car.progress / n);
    if (lapsDone >= car.lap && car.maxSector >= 3) {
      const lapTime = this.raceTime - car.lapStart;
      car.lastLap = lapTime;
      if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
      car.lapStart = this.raceTime;
      car.maxSector = 0;
      car.sector = 0;
      if (lapsDone >= TOTAL_LAPS) {
        car.finished = true;
        car.finishTime = this.raceTime;
        this.finishOrder.push(car);
        events.push({ type: 'finish', car });
        if (car.isPlayer) {
          this.state = 'finished';
          this.banner = { text: 'FINISH!', until: this.raceTime + 3 };
        }
      } else {
        car.lap = lapsDone + 1;
        events.push({ type: 'lap', car, lap: car.lap });
        if (car.isPlayer && car.lap === TOTAL_LAPS) {
          this.banner = { text: 'FINAL LAP', until: this.raceTime + 2.6 };
          events.push({ type: 'finalLap' });
        }
      }
    }
    // Wrong-way detection: progress falling over the last second.
    car.progressTrail.push(car.progress);
    if (car.progressTrail.length > 70) car.progressTrail.shift();
    if (car.progressTrail.length >= 60) {
      const drop = car.progressTrail[0] - car.progress;
      car.wrongWay = drop > 26 && car.speed > 60;
    }
  }

  // Standings: finishers by time, then everyone else by progress.
  updateStandings() {
    const sorted = this.cars.slice().sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    sorted.forEach((car, i) => { car.position = i + 1; });
    this.standings = sorted;
  }

  // Seconds behind the leader for the HUD and the results table. Unfinished
  // cars get an estimate from their progress deficit at their recent pace.
  gapToLeader(car) {
    const leader = this.standings[0];
    if (car === leader) return 0;
    if (car.finished && leader.finished) return car.finishTime - leader.finishTime;
    const deficitPx = (leader.progress - car.progress) * this.track.ds;
    const pace = Math.max(160, Math.abs(car.vf));
    return deficitPx / pace;
  }

  // Put a car back on the racing line after a spin or a trip into the scenery.
  resetCarToTrack(car) {
    const loc = this.track.locateAnywhere(car.x, car.y);
    const s = loc.sample;
    car.x = s.x + s.nx * s.line;
    car.y = s.y + s.ny * s.line;
    car.angle = s.angle;
    car.vx = 0; car.vy = 0; car.vf = 0; car.vr = 0;
    car.sampleIndex = loc.index;
    car.lateral = s.line;
  }
}

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
