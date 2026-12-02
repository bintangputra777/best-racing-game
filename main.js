// main.js - Apex Ridge Grand Prix entry point. Builds the circuit, runs the
// fixed-step simulation behind a smoothed follow camera, spawns dust, smoke
// and sparks from what the cars are doing, and moves between the title screen,
// the countdown, the race and the results. A ?shot=title|grid|race|finish URL
// stages the game for its screenshots by fast-forwarding the real simulation
// with a rival driver at the player's wheel.

import { Track, WORLD_W, WORLD_H } from './track.js';
import { Race } from './race.js';
import { Input } from './input.js';
import { SoundEngine } from './audio.js';
import { prerenderTrack, drawWorld, drawHUD, drawTitle, drawResults, drawPaused } from './render.js';

const VIEW = { w: 1280, h: 720 };
const STEP = 1 / 120; // physics substep; two per 60 Hz frame keeps contacts stable

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 7) || 7;
const shot = params.get('shot');

const track = new Track(seed);
const trackCanvas = prerenderTrack(track, seed);
const race = new Race(track);
const input = new Input(canvas);
const sound = new SoundEngine();

const camera = { x: 1400, y: 1650, zoom: 1.05 };
const fx = { particles: [], skids: [] };
let screen = 'title'; // title | race | results
let paused = false;
let frozen = false; // screenshot modes hold one staged frame
let simTime = 0;
let lastSkidAt = new Map();

window.addEventListener('error', (e) => {
  const el = document.getElementById('errlog');
  if (el) el.textContent += `ERROR: ${e.message}\n`;
});

// Fit the 1280x720 canvas into the window, keeping the 16:9 frame.
function fitCanvas() {
  const scale = Math.min(window.innerWidth / VIEW.w, window.innerHeight / VIEW.h);
  canvas.style.width = `${Math.floor(VIEW.w * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW.h * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

// ---------------------------------------------------------------- particles

function spawnParticle(kind, x, y, vx, vy, life, size, color) {
  if (fx.particles.length > 420) return;
  fx.particles.push({ kind, x, y, vx, vy, life, maxLife: life, size, color });
}

function updateFx(dt) {
  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const p = fx.particles[i];
    p.life -= dt;
    if (p.life <= 0) { fx.particles.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.exp(-1.6 * dt);
    p.vy *= Math.exp(-1.6 * dt);
  }
  for (let i = fx.skids.length - 1; i >= 0; i--) {
    fx.skids[i].alpha -= dt / 42;
    if (fx.skids[i].alpha <= 0) fx.skids.splice(i, 1);
  }
}

// Dust off the grass, smoke off sliding tyres, black lines where they slid.
function carFx(car, dt) {
  const rearX = car.x - Math.cos(car.angle) * 15;
  const rearY = car.y - Math.sin(car.angle) * 15;
  if (car.surface === 'grass' && car.speed > 70) {
    spawnParticle('dust', rearX, rearY, -car.vx * 0.22, -car.vy * 0.22, 0.8, 9, 'rgba(168,140,92,A)');
  }
  if (car.sliding) {
    spawnParticle('smoke', rearX, rearY, -car.vx * 0.12, -car.vy * 0.12, 0.65, 8, 'rgba(210,214,220,A)');
    const prev = lastSkidAt.get(car.id);
    if (prev && Math.hypot(rearX - prev.x, rearY - prev.y) > 7) {
      fx.skids.push({ x1: prev.x, y1: prev.y, x2: rearX, y2: rearY, alpha: 1 });
      if (fx.skids.length > 1100) fx.skids.splice(0, fx.skids.length - 1100);
      lastSkidAt.set(car.id, { x: rearX, y: rearY });
    } else if (!prev) {
      lastSkidAt.set(car.id, { x: rearX, y: rearY });
    }
  } else {
    lastSkidAt.delete(car.id);
  }
  if (car.surface === 'kerb' && car.speed > 200 && Math.random() < dt * 14) {
    spawnParticle('spark', car.x, car.y, -car.vx * 0.3, -car.vy * 0.3, 0.3, 2, '');
  }
}

// ------------------------------------------------------------------- camera

function updateCamera(dt) {
  const p = race.player;
  if (race.state === 'countdown' || race.state === 'grid') {
    const s0 = track.at(6);
    camera.x += (s0.x - camera.x) * Math.min(1, dt * 3);
    camera.y += (s0.y - 40 - camera.y) * Math.min(1, dt * 3);
    camera.zoom += (1.02 - camera.zoom) * Math.min(1, dt * 3);
    clampCamera();
    return;
  }
  const tx = p.x + p.vx * 0.34;
  const ty = p.y + p.vy * 0.34;
  const k = 1 - Math.exp(-5.2 * dt);
  camera.x += (tx - camera.x) * k;
  camera.y += (ty - camera.y) * k;
  const ratio = Math.min(1, Math.abs(p.vf) / 575);
  const targetZoom = 1.14 - ratio * 0.27;
  camera.zoom += (targetZoom - camera.zoom) * Math.min(1, dt * 2.4);
  clampCamera();
}

// Keep the view inside the painted world so the frame never shows void.
function clampCamera() {
  const halfW = VIEW.w / 2 / camera.zoom;
  const halfH = VIEW.h / 2 / camera.zoom;
  camera.x = Math.max(halfW - 70, Math.min(WORLD_W - halfW + 70, camera.x));
  camera.y = Math.max(halfH - 70, Math.min(WORLD_H - halfH + 70, camera.y));
}

function snapCameraToPlayer() {
  const p = race.player;
  camera.x = p.x + p.vx * 0.34;
  camera.y = p.y + p.vy * 0.34;
  camera.zoom = 1.14 - Math.min(1, Math.abs(p.vf) / 575) * 0.27;
  clampCamera();
}

// --------------------------------------------------------------- simulation

function handleEvents(events) {
  for (const e of events) {
    if (e.type === 'beep') sound.countdownBeep();
    else if (e.type === 'go') sound.goBeep();
    else if (e.type === 'lap' && e.car.isPlayer) sound.lapChime();
    else if (e.type === 'finalLap') sound.lapChime();
    else if (e.type === 'finish' && e.car.isPlayer) sound.fanfare();
    else if (e.type === 'scrape') {
      sound.scrape(e.strength);
      const c = e.car;
      for (let i = 0; i < 7; i++) {
        const a = Math.random() * Math.PI * 2;
        spawnParticle('spark', c.x, c.y, Math.cos(a) * 190, Math.sin(a) * 190, 0.32, 2, '');
      }
    }
  }
}

function stepSimulation(dt) {
  const frame = input.read();
  const events = race.step(dt, frame);
  handleEvents(events);
  for (const car of race.cars) carFx(car, dt);
  updateFx(dt);
  simTime += dt;
  if (race.state === 'finished' && screen === 'race') screen = 'results';
}

// Fast-forward the real simulation with a rival driving the player's car,
// until `done` accepts the state or the step budget runs out.
function fastForward(done, maxSeconds) {
  race.demo = true;
  race.startCountdown();
  const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  const maxSteps = Math.floor(maxSeconds / STEP);
  for (let i = 0; i < maxSteps; i++) {
    race.step(STEP, idle);
    for (const car of race.cars) carFx(car, STEP);
    updateFx(STEP);
    simTime += STEP;
    if (i % 30 === 0 && done()) break;
  }
  snapCameraToPlayer();
}

// Stage the action screenshot: run the demo race once, scoring every quarter
// second for cornering, a close rival, fresh skid marks and speed; then run
// the identical (deterministic) simulation again to the best-scoring step
// and freeze there.
function stageRaceShot() {
  const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  const runTo = (steps) => {
    race.demo = true;
    race.startCountdown();
    fx.particles.length = 0;
    fx.skids.length = 0;
    lastSkidAt.clear();
    for (let i = 0; i < steps; i++) {
      race.step(STEP, idle);
      for (const car of race.cars) carFx(car, STEP);
      updateFx(STEP);
    }
  };
  const scoreFrame = () => {
    const p = race.player;
    if (race.state !== 'racing' || p.lap < 2) return -1;
    const corner = Math.min(1, Math.abs(track.at(p.sampleIndex).curv) / 0.006);
    let rival = 0;
    for (const c of race.cars) {
      if (c.isPlayer) continue;
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      rival = Math.max(rival, Math.max(0, 1 - d / 400));
    }
    let nearSkids = 0;
    for (const m of fx.skids) {
      if (Math.hypot(m.x2 - p.x, m.y2 - p.y) < 460) nearSkids++;
    }
    const skid = Math.min(1, nearSkids / 22);
    const pace = Math.max(0, 1 - Math.abs(Math.abs(p.vf) - 390) / 320);
    return corner * 2 + rival * 2.3 + skid * 1.3 + pace * 0.6;
  };
  // Pass 1: find the best step.
  race.demo = true;
  race.startCountdown();
  fx.particles.length = 0;
  fx.skids.length = 0;
  lastSkidAt.clear();
  let bestStep = 0, bestScore = -1;
  const maxSteps = Math.floor(300 / STEP);
  for (let i = 0; i < maxSteps; i++) {
    race.step(STEP, idle);
    for (const car of race.cars) carFx(car, STEP);
    updateFx(STEP);
    if (i % 30 === 0) {
      const s = scoreFrame();
      if (s > bestScore) { bestScore = s; bestStep = i; }
      if (race.player.lap >= 4) break;
    }
  }
  // Pass 2: replay to that step and freeze.
  runTo(bestStep);
  snapCameraToPlayer();
}

// ------------------------------------------------------------ screenshot kit

function stageShot(name) {
  frozen = true;
  if (name === 'title') {
    screen = 'title';
    race.toGrid();
  } else if (name === 'grid') {
    screen = 'race';
    race.startCountdown();
    race.countdownT = 1.55; // "2" on screen, two red lamps lit
    const mid = track.pointAt(-16, 0); // between the grid and the gantry
    camera.x = mid.x;
    camera.y = mid.y - 46;
    camera.zoom = 0.95;
    clampCamera();
  } else if (name === 'race') {
    screen = 'race';
    stageRaceShot();
  } else if (name === 'finish') {
    screen = 'results';
    fastForward(() => race.player.finished, 420);
  }
}

// ------------------------------------------------------------------- screens

function beginRace() {
  sound.unlock();
  race.demo = false;
  race.startCountdown();
  screen = 'race';
  paused = false;
  fx.particles.length = 0;
  fx.skids.length = 0;
  snapCameraToPlayer();
}

function toTitle() {
  race.toGrid();
  screen = 'title';
  paused = false;
}

let accumulator = 0;
let lastStamp = performance.now();

function frame(stamp) {
  requestAnimationFrame(frame);
  let dt = (stamp - lastStamp) / 1000;
  lastStamp = stamp;
  if (dt > 0.12) dt = 0.12;

  if (!frozen) {
    if (input.takePause() && screen === 'race') paused = !paused;
    if (screen === 'title') {
      if (input.takeConfirm()) beginRace();
    } else if (screen === 'results') {
      if (input.takeConfirm()) beginRace();
      if (input.keys.has('escape')) toTitle();
    } else if (screen === 'race') {
      if (input.takeReset() && race.state === 'racing') race.resetCarToTrack(race.player);
      if (!paused) {
        accumulator += dt;
        while (accumulator >= STEP) {
          stepSimulation(STEP);
          accumulator -= STEP;
        }
        updateCamera(dt);
      }
    }
    sound.engine(
      Math.min(1, Math.abs(race.player.vf) / 575),
      input.read().throttle,
      screen === 'race' && race.state === 'racing' && !paused,
    );
  }

  const now = simTime;
  if (screen === 'title') {
    drawTitle(ctx, race, trackCanvas, VIEW, now);
  } else if (screen === 'results') {
    drawResults(ctx, race, trackCanvas, VIEW);
  } else {
    drawWorld(ctx, race, trackCanvas, camera, VIEW, fx);
    drawHUD(ctx, race, VIEW, now);
    if (paused) drawPaused(ctx, VIEW);
  }
}

if (shot) stageShot(shot);
requestAnimationFrame(frame);
