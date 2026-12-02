// car.js - one race car: its arcade physics and its paintwork. The model splits
// velocity into forward and sideways parts; sideways velocity decays at the
// tyres' grip rate, which is what makes the car feel planted on asphalt, loose
// on grass, and sideways under the handbrake. Drawing lives in render.js; this
// module only moves the car and remembers how it is sliding.

import { WORLD_W, WORLD_H } from './track.js';

export const TOP_SPEED = 575; // px/s on asphalt, about 328 km/h on the HUD
const GRASS_TOP = 235;
const ENGINE = 430; // px/s^2 at a standstill, tapering toward top speed
const BRAKE_DECEL = 620;
const REVERSE_TOP = 95;
const WHEELBASE = 46;
const MAX_YAW = 2.5; // rad/s

const SURFACE = {
  asphalt: { grip: 9.5, drag: 0.22, top: TOP_SPEED, power: 1.0 },
  kerb: { grip: 7.6, drag: 0.34, top: TOP_SPEED * 0.94, power: 0.92 },
  grass: { grip: 4.1, drag: 1.25, top: GRASS_TOP, power: 0.55 },
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Paintwork and silhouette per car, so the field reads apart at a glance.
export const LIVERIES = [
  { body: '#d7263d', accent: '#ffffff', wing: '#1c1f26', nose: 1.0, wingH: 1.0, stripe: 'twin' },
  { body: '#2563eb', accent: '#ffd23f', wing: '#101827', nose: 0.86, wingH: 1.25, stripe: 'single' },
  { body: '#f5b301', accent: '#20242c', wing: '#20242c', nose: 1.12, wingH: 0.8, stripe: 'single' },
  { body: '#1f9d63', accent: '#e8fff3', wing: '#0f2a1d', nose: 0.94, wingH: 1.1, stripe: 'twin' },
  { body: '#7c3aed', accent: '#ff8fab', wing: '#241040', nose: 1.06, wingH: 0.9, stripe: 'band' },
  { body: '#f97316', accent: '#fff7ed', wing: '#331a05', nose: 0.9, wingH: 1.18, stripe: 'band' },
];

export class Car {
  constructor(id, name, livery, isPlayer) {
    this.id = id;
    this.name = name;
    this.livery = livery;
    this.isPlayer = isPlayer;
    this.number = id + 1;
    this.radius = 17;
    this.reset(0, 0, 0);
  }

  reset(x, y, angle) {
    this.x = x; this.y = y; this.angle = angle;
    this.vx = 0; this.vy = 0;
    this.vf = 0; this.vr = 0; // forward / sideways speed, for HUD and effects
    this.steerVis = 0; // smoothed steering, turns the front wheels on screen
    this.braking = false;
    this.surface = 'asphalt';
    this.sampleIndex = 0;
    this.lateral = 0;
    this.progress = 0; // unwrapped centreline samples travelled
    this.lap = 1;
    this.sector = 0;
    this.maxSector = 0;
    this.lapStart = 0;
    this.lastLap = null;
    this.bestLap = null;
    this.finished = false;
    this.finishTime = null;
    this.startDelay = 0;
    this.wrongWay = false;
    this.progressTrail = [];
  }

  get speed() {
    return Math.hypot(this.vx, this.vy);
  }

  get kmh() {
    return Math.round(Math.abs(this.vf) * 0.57);
  }

  // One physics step. input: { throttle, brake, steer, handbrake }.
  step(dt, input, track) {
    const loc = track.locate(this.x, this.y, this.sampleIndex);
    this.sampleIndex = loc.index;
    this.lateral = loc.lateral;
    this.surface = track.surface(loc);
    const surf = SURFACE[this.surface];

    const fx = Math.cos(this.angle), fy = Math.sin(this.angle);
    const rx = -fy, ry = fx;
    let vf = this.vx * fx + this.vy * fy;
    let vr = this.vx * rx + this.vy * ry;

    // Steering: full lock at parking speed, a whisper of it at top speed.
    // The yaw rate is also capped by what the tyres can hold sideways, so a
    // corner taken too fast pushes the car wide instead of turning harder:
    // braking early is what makes the corner.
    const speedRatio = clamp(Math.abs(vf) / TOP_SPEED, 0, 1);
    const steerAngle = input.steer * (0.54 - 0.43 * speedRatio);
    this.steerVis += (input.steer - this.steerVis) * Math.min(1, dt * 14);
    this.throttleVis = input.throttle;
    let yaw = (vf * Math.tan(steerAngle)) / WHEELBASE;
    if (input.handbrake && Math.abs(vf) > 90) yaw += input.steer * 0.85; // flick into a drift
    const gripYawCap = Math.min(MAX_YAW, 545 / Math.max(Math.abs(vf), 60));
    this.angle += clamp(yaw, -gripYawCap, gripYawCap) * dt;

    // Engine and brakes along the car's nose.
    if (input.throttle > 0) {
      const headroom = Math.max(0, 1 - vf / surf.top);
      vf += input.throttle * ENGINE * surf.power * headroom * dt;
    } else if (vf > 0) {
      vf = Math.max(0, vf - 46 * dt); // engine braking
    }
    this.braking = input.brake > 0.05 && vf > 8;
    if (input.brake > 0) {
      if (vf > 4) vf = Math.max(0, vf - BRAKE_DECEL * input.brake * dt);
      else vf = Math.max(-REVERSE_TOP, vf - 260 * input.brake * dt);
    }
    if (input.handbrake) vf *= Math.exp(-0.55 * dt);
    vf *= Math.exp(-surf.drag * dt);
    if (vf > surf.top) vf = surf.top + (vf - surf.top) * Math.exp(-2.2 * dt);

    // Sideways velocity bleeds off at the grip rate; the handbrake cuts it.
    const grip = input.handbrake ? 1.9 : surf.grip;
    vr *= Math.exp(-grip * dt);

    // Recompose in the (possibly turned) car frame and move.
    const nfx = Math.cos(this.angle), nfy = Math.sin(this.angle);
    this.vx = nfx * vf - nfy * vr;
    this.vy = nfy * vf + nfx * vr;
    this.vf = vf;
    this.vr = vr;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // Soft world edge: the circuit sits well inside it, this only catches runaways.
    const m = 46;
    if (this.x < m) { this.x = m; this.vx = Math.max(0, this.vx); }
    if (this.x > WORLD_W - m) { this.x = WORLD_W - m; this.vx = Math.min(0, this.vx); }
    if (this.y < m) { this.y = m; this.vy = Math.max(0, this.vy); }
    if (this.y > WORLD_H - m) { this.y = WORLD_H - m; this.vy = Math.min(0, this.vy); }

    // Unwrapped progress for laps and positions.
    const after = track.locate(this.x, this.y, this.sampleIndex);
    let delta = after.index - this.sampleIndex;
    const n = track.count;
    if (delta > n / 2) delta -= n;
    if (delta < -n / 2) delta += n;
    this.progress += delta;
    this.sampleIndex = after.index;
    this.lateral = after.lateral;
  }

  // True while the tyres are sliding hard enough to leave marks and smoke.
  get sliding() {
    return Math.abs(this.vr) > 30 && Math.abs(this.vf) > 110;
  }
}

// Pairwise car contact: push apart along the line of centres and trade a
// little speed, so a nudge reads as a scrape instead of a ghost pass.
// Returns the impact strength (0 when there was no contact).
export function collideCars(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const minDist = a.radius + b.radius;
  const d2 = dx * dx + dy * dy;
  if (d2 >= minDist * minDist || d2 < 1e-6) return 0;
  const d = Math.sqrt(d2);
  const nx = dx / d, ny = dy / d;
  const overlap = (minDist - d) / 2;
  a.x -= nx * overlap; a.y -= ny * overlap;
  b.x += nx * overlap; b.y += ny * overlap;
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel < 0) {
    const impulse = -rel * 0.62;
    a.vx -= nx * impulse; a.vy -= ny * impulse;
    b.vx += nx * impulse; b.vy += ny * impulse;
    return Math.min(1, -rel / 220);
  }
  return 0.15;
}

// Tyre stacks are soft walls: the car bounces off with a speed penalty.
export function collideTyreStack(car, stack) {
  const dx = car.x - stack.x, dy = car.y - stack.y;
  const minDist = car.radius + stack.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= minDist * minDist || d2 < 1e-6) return 0;
  const d = Math.sqrt(d2);
  const nx = dx / d, ny = dy / d;
  car.x = stack.x + nx * minDist;
  car.y = stack.y + ny * minDist;
  const into = car.vx * nx + car.vy * ny;
  if (into < 0) {
    car.vx -= nx * into * 1.35;
    car.vy -= ny * into * 1.35;
    car.vx *= 0.72; car.vy *= 0.72;
    return Math.min(1, -into / 200);
  }
  return 0;
}
