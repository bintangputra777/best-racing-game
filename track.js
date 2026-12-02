// track.js - the Apex Ridge circuit: a closed Catmull-Rom spline through hand-placed
// control points, resampled to uniform spacing. Everything the rest of the game needs
// about the road lives here: centreline samples with tangents, normals and curvature,
// the racing line, corner target speeds, surface lookup (asphalt / kerb / grass),
// the start grid, lap sectors, and the seeded placement of trackside scenery.

export const WORLD_W = 2800;
export const WORLD_H = 2000;
export const HALF_WIDTH = 96; // half the asphalt width, in world pixels
const SAMPLE_DS = 6; // centreline sample spacing, in world pixels

// Control points of the circuit, in driving order. The lap starts on the long
// bottom straight, runs east into a fast right-hander, sweeps across the top,
// dives through an S-curve into a tight hairpin, then descends the west side
// back onto the straight.
const CONTROL_POINTS = [
  [720, 1690], [1500, 1715], [2140, 1645], [2490, 1390],
  [2555, 1040], [2310, 790], [2460, 545], [2140, 345],
  [1640, 300], [1190, 425], [905, 295], [545, 385],
  [375, 625], [525, 905], [415, 1205], [605, 1505],
];

// Small deterministic RNG (mulberry32) so scenery and AI flavour are stable per seed.
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Dense spline points, then a uniform arc-length resample.
function buildCentreline() {
  const dense = [];
  const n = CONTROL_POINTS.length;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i + n - 1) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let s = 0; s < 60; s++) dense.push(catmullRom(p0, p1, p2, p3, s / 60));
  }
  const cum = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1], b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[cum.length - 1];
  const count = Math.round(total / SAMPLE_DS);
  const samples = [];
  let seg = 0;
  for (let i = 0; i < count; i++) {
    const target = (i / count) * total;
    while (seg < dense.length - 1 && cum[seg + 1] < target) seg++;
    const a = dense[seg % dense.length], b = dense[(seg + 1) % dense.length];
    const segLen = Math.max(1e-6, cum[seg + 1] - cum[seg]);
    const f = (target - cum[seg]) / segLen;
    samples.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f });
  }
  return { samples, length: total };
}

// Wrap-aware moving average over a per-sample array.
function smoothWrap(values, radius, passes) {
  const n = values.length;
  let src = values.slice();
  for (let p = 0; p < passes; p++) {
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0, w = 0;
      for (let k = -radius; k <= radius; k++) {
        const weight = radius + 1 - Math.abs(k);
        sum += src[(i + k + n) % n] * weight;
        w += weight;
      }
      out[i] = sum / w;
    }
    src = out;
  }
  return src;
}

export class Track {
  constructor(seed = 1) {
    const { samples, length } = buildCentreline();
    // Rotate the sample ring so sample 0 (the start/finish line) sits in the
    // middle of the main straight, with the grid behind it on flat road
    // instead of wrapped around the final corner.
    let startIdx = 0, bestD = Infinity;
    samples.forEach((s, i) => {
      const d = (s.x - 1500) ** 2 + (s.y - 1715) ** 2;
      if (d < bestD) { bestD = d; startIdx = i; }
    });
    this.samples = samples.slice(startIdx).concat(samples.slice(0, startIdx));
    this.count = samples.length;
    this.length = length;
    this.ds = length / this.count;
    this.halfWidth = HALF_WIDTH;
    this.deriveGeometry();
    this.deriveRacingLine();
    this.deriveSpeeds();
    this.deriveKerbs();
    this.decorate(seed);
  }

  at(i) {
    const n = this.count;
    return this.samples[((i % n) + n) % n];
  }

  // Tangents, normals and signed curvature (radians per pixel) for every sample.
  deriveGeometry() {
    const n = this.count;
    for (let i = 0; i < n; i++) {
      const prev = this.at(i - 2), next = this.at(i + 2), s = this.at(i);
      let tx = next.x - prev.x, ty = next.y - prev.y;
      const m = Math.hypot(tx, ty) || 1;
      tx /= m; ty /= m;
      s.tx = tx; s.ty = ty;
      s.nx = -ty; s.ny = tx; // left-hand normal
      s.angle = Math.atan2(ty, tx);
    }
    for (let i = 0; i < n; i++) {
      const a = this.at(i - 6), b = this.at(i + 6);
      let d = b.angle - a.angle;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      this.at(i).curv = d / (12 * this.ds);
    }
  }

  // Racing line: lean toward the inside of the corner ahead, then smooth so the
  // line flows outside-inside-outside instead of zig-zagging.
  deriveRacingLine() {
    const n = this.count;
    const raw = new Array(n);
    for (let i = 0; i < n; i++) {
      const here = this.at(i), ahead = this.at(i + 34);
      const turnX = ahead.tx - here.tx, turnY = ahead.ty - here.ty;
      const side = turnX * here.nx + turnY * here.ny; // >0: road bends toward +normal
      raw[i] = Math.max(-0.62, Math.min(0.62, side * 1.15)) * this.halfWidth;
    }
    const smooth = smoothWrap(raw, 9, 2);
    for (let i = 0; i < n; i++) this.at(i).line = smooth[i];
  }

  // Corner target speeds from curvature, then a backward braking pass so a fast
  // sample never promises more speed than the brakes can shed before the corner.
  deriveSpeeds() {
    const n = this.count;
    const LAT_ACCEL = 520; // px/s^2 the tyres can hold sideways (matches car.js)
    const BRAKE = 600; // px/s^2 of braking
    const TOP = 575, MIN = 128;
    const v = new Array(n);
    for (let i = 0; i < n; i++) {
      const k = Math.abs(this.at(i).curv);
      v[i] = k < 1e-5 ? TOP : Math.max(MIN, Math.min(TOP, Math.sqrt(LAT_ACCEL / k)));
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const next = v[(i + 1) % n];
        const allowed = Math.sqrt(next * next + 2 * BRAKE * this.ds);
        if (v[i] > allowed) v[i] = allowed;
      }
    }
    for (let i = 0; i < n; i++) this.at(i).speed = v[i];
  }

  // Kerbs on the inside and outside of real corners, where |curvature| is high.
  deriveKerbs() {
    const n = this.count;
    for (let i = 0; i < n; i++) {
      const s = this.at(i);
      const bend = Math.abs(s.curv) * this.ds * 60; // radians over ~60 samples
      s.kerbIn = bend > 0.16;
      s.kerbOut = bend > 0.30;
    }
  }

  // Nearest centreline sample to a point, searched around a hint index so a car
  // keeps a stable progress reading frame to frame.
  locate(x, y, hint = 0) {
    const n = this.count;
    let best = hint, bestD = Infinity;
    for (let k = -70; k <= 70; k++) {
      const i = ((hint + k) % n + n) % n;
      const s = this.samples[i];
      const dx = x - s.x, dy = y - s.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    const s = this.samples[best];
    const lateral = (x - s.x) * s.nx + (y - s.y) * s.ny;
    return { index: best, lateral, dist: Math.sqrt(bestD), sample: s };
  }

  // Full nearest-sample search, used once per car at spawn.
  locateAnywhere(x, y) {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < this.count; i++) {
      const s = this.samples[i];
      const dx = x - s.x, dy = y - s.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    return this.locate(x, y, best);
  }

  // 'asphalt' | 'kerb' | 'grass' for a located point.
  surface(loc) {
    const lat = Math.abs(loc.lateral);
    if (lat <= this.halfWidth) return 'asphalt';
    if (lat <= this.halfWidth + 15) {
      const inside = loc.lateral * loc.sample.curv > 0; // same side as the bend
      if (inside ? loc.sample.kerbIn : loc.sample.kerbOut) return 'kerb';
    }
    return 'grass';
  }

  // World point at a progress index with a lateral offset.
  pointAt(index, lateral) {
    const s = this.at(Math.round(index));
    return { x: s.x + s.nx * lateral, y: s.y + s.ny * lateral, angle: s.angle };
  }

  // Six grid slots behind the start line (sample 0), two abreast.
  gridSlots() {
    const slots = [];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 2; col++) {
        const back = 42 + row * 70; // pixels behind the line
        const idx = Math.round(-back / this.ds);
        const lat = col === 0 ? -30 : 30;
        slots.push(this.pointAt(idx, lat));
      }
    }
    return slots;
  }

  // Trackside scenery, placed with the seeded RNG: trees away from the road,
  // tyre stacks guarding corner exits, a grandstand on the main straight,
  // distance boards before the heavy braking zones, and a banner bridge.
  decorate(seed) {
    const rng = makeRng(seed * 7919 + 13);
    const trees = [];
    let guard = 0;
    while (trees.length < 240 && guard++ < 6000) {
      const x = 60 + rng() * (WORLD_W - 120);
      const y = 60 + rng() * (WORLD_H - 120);
      const loc = this.locateAnywhere(x, y);
      if (loc.dist < this.halfWidth + 46) continue;
      trees.push({ x, y, r: 16 + rng() * 22, tone: rng() });
    }
    const tyreStacks = [];
    for (let i = 0; i < this.count; i += 11) {
      const s = this.at(i);
      const bend = Math.abs(s.curv) * this.ds * 60;
      if (bend < 0.5) continue;
      const out = s.curv > 0 ? -1 : 1; // outside of the bend
      const lat = out * (this.halfWidth + 26);
      tyreStacks.push({ x: s.x + s.nx * lat, y: s.y + s.ny * lat, r: 15, seed: rng() });
    }
    const boards = [];
    for (let i = 0; i < this.count; i += 4) {
      const s = this.at(i);
      const ahead = this.at(i + 40);
      if (s.speed - ahead.speed > 230) {
        boards.push({ index: i, x: s.x + s.nx * (this.halfWidth + 30), y: s.y + s.ny * (this.halfWidth + 30), angle: s.angle });
      }
    }
    // Grandstand: outside the main straight, near the start line.
    const gs = this.pointAt(Math.round(240 / this.ds), -(this.halfWidth + 95));
    this.scenery = {
      trees,
      tyreStacks,
      boards: boards.slice(0, 8),
      grandstand: { x: gs.x, y: gs.y, angle: gs.angle },
      bridgeIndex: Math.round(this.count * 0.52),
      rng,
    };
  }
}
