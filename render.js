// render.js - everything the player sees. The static circuit (grass, asphalt,
// kerbs, scenery) is painted once onto a world-sized canvas; each frame then
// draws that canvas through the camera, lays skid marks and particles over it,
// draws the cars, and finishes with the HUD. The title and results screens
// reuse the same painted circuit, fitted to the screen.

import { WORLD_W, WORLD_H, makeRng } from './track.js';
import { TOTAL_LAPS, formatTime } from './race.js';

const FONT = '"Segoe UI", system-ui, -apple-system, sans-serif';

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function panel(ctx, x, y, w, h) {
  rr(ctx, x, y, w, h, 10);
  ctx.fillStyle = 'rgba(9, 13, 20, 0.58)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function text(ctx, str, x, y, size, weight = 700, color = '#ffffff', align = 'left') {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
}

// A stroked path along the centreline at a lateral offset.
function offsetPath(track, lateralFn) {
  const path = new Path2D();
  for (let i = 0; i <= track.count; i++) {
    const s = track.at(i);
    const lat = typeof lateralFn === 'function' ? lateralFn(s, i) : lateralFn;
    const x = s.x + s.nx * lat, y = s.y + s.ny * lat;
    if (i === 0) path.moveTo(x, y); else path.lineTo(x, y);
  }
  path.closePath();
  return path;
}

// Paint the whole static circuit once. Returns the offscreen canvas.
export function prerenderTrack(track, seed) {
  const c = document.createElement('canvas');
  c.width = WORLD_W;
  c.height = WORLD_H;
  const ctx = c.getContext('2d');
  const rng = makeRng(seed * 31 + 7);
  const hw = track.halfWidth;

  // Grass with mow stripes and speckle.
  ctx.fillStyle = '#3d6a33';
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  for (let x = 0; x < WORLD_W; x += 150) {
    ctx.fillStyle = (x / 150) % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
    ctx.fillRect(x, 0, 150, WORLD_H);
  }
  for (let i = 0; i < 5200; i++) {
    const g = 70 + Math.floor(rng() * 60);
    ctx.fillStyle = `rgba(${g - 30},${g + 40},${g - 40},0.20)`;
    ctx.fillRect(rng() * WORLD_W, rng() * WORLD_H, 3, 3);
  }

  // Asphalt: dark apron, road surface, wear on the racing line, edge lines.
  const centre = offsetPath(track, 0);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#26292e';
  ctx.lineWidth = hw * 2 + 30;
  ctx.stroke(centre);
  ctx.strokeStyle = '#484e57';
  ctx.lineWidth = hw * 2;
  ctx.stroke(centre);
  for (let i = 0; i < 2600; i++) {
    const s = track.at(Math.floor(rng() * track.count));
    const lat = (rng() * 2 - 1) * (hw - 6);
    const v = 58 + Math.floor(rng() * 26);
    ctx.fillStyle = `rgba(${v},${v + 3},${v + 8},0.35)`;
    ctx.fillRect(s.x + s.nx * lat, s.y + s.ny * lat, 3, 3);
  }
  ctx.strokeStyle = 'rgba(12,13,16,0.13)';
  ctx.lineWidth = 56;
  ctx.stroke(offsetPath(track, (s) => s.line));
  ctx.strokeStyle = 'rgba(12,13,16,0.08)';
  ctx.lineWidth = 30;
  ctx.stroke(offsetPath(track, (s) => s.line));
  ctx.strokeStyle = 'rgba(245,247,250,0.88)';
  ctx.lineWidth = 4;
  ctx.stroke(offsetPath(track, hw - 5));
  ctx.stroke(offsetPath(track, -(hw - 5)));

  // Kerbs: alternating red and white blocks on corner insides and outsides.
  for (let i = 0; i < track.count; i++) {
    const s = track.at(i);
    const sides = [];
    if (s.kerbIn) sides.push(Math.sign(s.curv) || 1);
    if (s.kerbOut) sides.push(-(Math.sign(s.curv) || 1));
    for (const side of sides) {
      const a = track.at(i), b = track.at(i + 2);
      ctx.fillStyle = Math.floor(i / 3) % 2 === 0 ? '#c92a2a' : '#eef1f4';
      ctx.beginPath();
      ctx.moveTo(a.x + a.nx * side * hw, a.y + a.ny * side * hw);
      ctx.lineTo(b.x + b.nx * side * hw, b.y + b.ny * side * hw);
      ctx.lineTo(b.x + b.nx * side * (hw + 15), b.y + b.ny * side * (hw + 15));
      ctx.lineTo(a.x + a.nx * side * (hw + 15), a.y + a.ny * side * (hw + 15));
      ctx.closePath();
      ctx.fill();
    }
  }

  // Pit apron and boxes along the main straight (infield side).
  ctx.strokeStyle = '#4d535c';
  ctx.lineWidth = 58;
  ctx.beginPath();
  for (let i = 10; i <= 330; i += 4) {
    const s = track.at(i);
    const x = s.x + s.nx * -(hw + 48), y = s.y + s.ny * -(hw + 48);
    if (i === 10) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(240,243,247,0.75)';
  ctx.lineWidth = 3;
  for (let i = 30; i <= 320; i += 26) {
    const s = track.at(i);
    const x = s.x + s.nx * -(hw + 48), y = s.y + s.ny * -(hw + 48);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(s.angle);
    ctx.strokeRect(-26, -17, 52, 34);
    ctx.restore();
  }

  // Start/finish chequered band, painted just before the gantry banner so
  // the line stays visible, and the painted grid slots behind it.
  const s0 = track.at(0);
  ctx.save();
  ctx.translate(s0.x, s0.y);
  ctx.rotate(s0.angle);
  const cell = (hw * 2) / 10;
  for (let col = 0; col < 10; col++) {
    for (let row = 0; row < 2; row++) {
      ctx.fillStyle = (col + row) % 2 === 0 ? '#14161a' : '#f4f6f8';
      ctx.fillRect(-36 + row * 9.6, -hw + col * cell, 9.6, cell);
    }
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(245,247,250,0.8)';
  ctx.lineWidth = 3;
  for (const slot of track.gridSlots()) {
    ctx.save();
    ctx.translate(slot.x, slot.y);
    ctx.rotate(slot.angle);
    ctx.strokeRect(-27, -15, 54, 30);
    ctx.restore();
  }

  paintScenery(ctx, track, rng);
  return c;
}

// Trees, tyre stacks, boards, grandstand, banner bridge and the start gantry.
function paintScenery(ctx, track, rng) {
  const hw = track.halfWidth;
  const sc = track.scenery;

  for (const t of sc.trees) {
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.beginPath();
    ctx.ellipse(t.x + 7, t.y + 9, t.r * 1.05, t.r * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    const light = 24 + t.tone * 12;
    ctx.fillStyle = `hsl(${102 + t.tone * 22}, 40%, ${light}%)`;
    ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `hsl(${106 + t.tone * 20}, 44%, ${light + 7}%)`;
    ctx.beginPath(); ctx.arc(t.x - t.r * 0.3, t.y - t.r * 0.3, t.r * 0.66, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `hsl(${110 + t.tone * 18}, 48%, ${light + 13}%)`;
    ctx.beginPath(); ctx.arc(t.x - t.r * 0.42, t.y - t.r * 0.42, t.r * 0.4, 0, Math.PI * 2); ctx.fill();
  }

  for (const st of sc.tyreStacks) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(st.x + 4, st.y + 5, st.r + 2, st.r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#22262c';
    ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e9edf1';
    ctx.beginPath(); ctx.arc(st.x - 2, st.y - 2, st.r * 0.72, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = st.seed > 0.5 ? '#c92a2a' : '#22262c';
    ctx.beginPath(); ctx.arc(st.x - 2, st.y - 2, st.r * 0.4, 0, Math.PI * 2); ctx.fill();
  }

  sc.boards.forEach((b, i) => {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle + Math.PI / 2);
    ctx.fillStyle = '#f4f6f8';
    ctx.fillRect(-17, -12, 34, 24);
    ctx.strokeStyle = '#14161a';
    ctx.lineWidth = 2;
    ctx.strokeRect(-17, -12, 34, 24);
    text(ctx, i % 2 === 0 ? '150' : '50', 0, 1, 13, 800, '#14161a', 'center');
    ctx.restore();
  });

  // Grandstand with a crowd of coloured dots and a named fascia.
  const g = sc.grandstand;
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.rotate(g.angle);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(-168, -30, 348, 104);
  ctx.fillStyle = '#2b3442';
  ctx.fillRect(-175, -42, 350, 96);
  const crowd = ['#e8e3d9', '#c9d4e3', '#e3b7b7', '#b7d9c0', '#f2d492', '#d9c2e9'];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 44; col++) {
      ctx.fillStyle = crowd[Math.floor(rng() * crowd.length)];
      ctx.beginPath();
      ctx.arc(-166 + col * 7.7, -30 + row * 11, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#3d4a5f';
  ctx.fillRect(-182, -58, 364, 20);
  text(ctx, 'APEX RIDGE', 0, -47, 15, 800, '#ffffff', 'center');
  ctx.restore();

  // Banner bridge over the far side of the circuit.
  const bs = track.at(sc.bridgeIndex);
  ctx.save();
  ctx.translate(bs.x, bs.y);
  ctx.rotate(bs.angle);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(-6, -hw - 26, 34, hw * 2 + 52);
  ctx.fillStyle = '#39424f';
  ctx.fillRect(-17, -hw - 34, 34, 26);
  ctx.fillRect(-17, hw + 8, 34, 26);
  ctx.fillStyle = '#16202c';
  ctx.fillRect(-19, -hw - 24, 38, hw * 2 + 48);
  ctx.strokeStyle = '#f5b301';
  ctx.lineWidth = 3;
  ctx.strokeRect(-19, -hw - 24, 38, hw * 2 + 48);
  ctx.save();
  ctx.rotate(-Math.PI / 2);
  text(ctx, 'APEX RIDGE', 0, 1, 26, 900, '#ffffff', 'center');
  ctx.restore();
  ctx.restore();

  // Start gantry: truss pillars, named banner, light housing (lamps are dynamic).
  const s0 = track.at(0);
  ctx.save();
  ctx.translate(s0.x, s0.y);
  ctx.rotate(s0.angle);
  ctx.fillStyle = '#39424f';
  ctx.fillRect(-9, -hw - 30, 18, 24);
  ctx.fillRect(-9, hw + 6, 18, 24);
  ctx.fillStyle = '#10161f';
  ctx.fillRect(-14, -hw - 18, 28, hw * 2 + 36);
  ctx.strokeStyle = '#d7263d';
  ctx.lineWidth = 3;
  ctx.strokeRect(-14, -hw - 18, 28, hw * 2 + 36);
  ctx.save();
  ctx.rotate(-Math.PI / 2);
  text(ctx, 'APEX RIDGE GRAND PRIX', 0, 1, 21, 900, '#ffffff', 'center');
  ctx.restore();
  ctx.restore();
}

// One car, drawn nose-first along +x in its local frame.
export function drawCar(ctx, car) {
  const L = car.livery;
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);

  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath();
  ctx.ellipse(2, 5, 27, 13.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Wheels; the fronts turn with the steering.
  const wheel = (x, y, steer) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(steer);
    ctx.fillStyle = '#121419';
    rr(ctx, -6, -3.4, 12, 6.8, 2.4);
    ctx.fill();
    ctx.fillStyle = '#3a3f47';
    ctx.beginPath(); ctx.arc(0, 0, 1.9, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  };
  const steerA = car.steerVis * 0.42;
  wheel(15, -11.5, steerA);
  wheel(15, 11.5, steerA);
  wheel(-15, -11.5, 0);
  wheel(-15, 11.5, 0);

  // Rear wing and front wing.
  ctx.fillStyle = L.wing;
  rr(ctx, -26, -13.5, 7, 27, 2);
  ctx.fill();
  rr(ctx, 19, -12.5, 6.5, 25, 2);
  ctx.fill();

  // Body: tapered nose, wide sidepods, short tail.
  const nose = 24 * L.nose;
  ctx.beginPath();
  ctx.moveTo(nose, 0);
  ctx.quadraticCurveTo(nose - 6, -7.5, 8, -9.5);
  ctx.quadraticCurveTo(-8, -12, -19, -10.5);
  ctx.quadraticCurveTo(-23, -6, -23, 0);
  ctx.quadraticCurveTo(-23, 6, -19, 10.5);
  ctx.quadraticCurveTo(-8, 12, 8, 9.5);
  ctx.quadraticCurveTo(nose - 6, 7.5, nose, 0);
  ctx.closePath();
  ctx.fillStyle = L.body;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Paintwork stripes.
  ctx.fillStyle = L.accent;
  if (L.stripe === 'twin') {
    ctx.fillRect(-21, -4.6, 40, 2.6);
    ctx.fillRect(-21, 2, 40, 2.6);
  } else if (L.stripe === 'single') {
    ctx.fillRect(-21, -1.8, 42, 3.6);
  } else {
    ctx.fillRect(4, -10.5, 6, 21);
  }

  // Cockpit, helmet and airbox.
  ctx.fillStyle = '#10131a';
  ctx.beginPath();
  ctx.ellipse(-3, 0, 9.5, 5.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = L.accent;
  ctx.beginPath(); ctx.arc(-4.5, 0, 3.1, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#10131a';
  ctx.fillRect(-6.2, -1.1, 3.4, 2.2);
  ctx.fillStyle = L.body;
  rr(ctx, -14.5, -2.6, 6, 5.2, 2);
  ctx.fill();

  // Number roundel on the nose.
  ctx.fillStyle = '#f7f9fb';
  ctx.beginPath(); ctx.arc(13.5, 0, 5.6, 0, Math.PI * 2); ctx.fill();
  text(ctx, String(car.number), 13.5, 0.5, 8.5, 900, '#14161a', 'center');

  // Brake light glow.
  if (car.braking) {
    ctx.save();
    ctx.shadowColor = '#ff2d2d';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#ff4040';
    ctx.fillRect(-24.5, -2.2, 2.6, 4.4);
    ctx.restore();
  }
  // Exhaust flame at full throttle: speed you can see.
  if (car.throttleVis > 0.92 && car.speed > 260) {
    const flicker = 4 + Math.random() * 5;
    ctx.fillStyle = 'rgba(255,150,40,0.85)';
    ctx.beginPath();
    ctx.moveTo(-24, -2.4);
    ctx.lineTo(-24 - flicker, 0);
    ctx.lineTo(-24, 2.4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(120,190,255,0.7)';
    ctx.beginPath();
    ctx.moveTo(-24, -1.2);
    ctx.lineTo(-24 - flicker * 0.55, 0);
    ctx.lineTo(-24, 1.2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// The world through the camera: painted circuit, skid marks, particles, cars.
export function drawWorld(ctx, race, trackCanvas, camera, view, fx) {
  const { w, h } = view;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#2f5529'; // grass tone beyond the painted world edge
  ctx.fillRect(0, 0, w, h);
  ctx.setTransform(camera.zoom, 0, 0, camera.zoom, w / 2 - camera.x * camera.zoom, h / 2 - camera.y * camera.zoom);
  ctx.drawImage(trackCanvas, 0, 0);

  // Skid marks.
  ctx.lineCap = 'round';
  for (const m of fx.skids) {
    ctx.strokeStyle = `rgba(14,15,18,${(m.alpha * 0.62).toFixed(3)})`;
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.moveTo(m.x1, m.y1);
    ctx.lineTo(m.x2, m.y2);
    ctx.stroke();
  }

  // Particles under the cars (dust, smoke), then cars, then sparks above.
  for (const p of fx.particles) {
    if (p.kind === 'spark') continue;
    const a = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color.replace('A', (a * 0.4).toFixed(3));
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (1.6 - a * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  const order = race.cars.slice().sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const car of order) drawCar(ctx, car);
  for (const p of fx.particles) {
    if (p.kind !== 'spark') continue;
    const a = Math.max(0, p.life / p.maxLife);
    ctx.strokeStyle = `rgba(255,${180 + Math.floor(a * 60)},60,${a.toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
    ctx.stroke();
  }

  drawStartLights(ctx, race);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// The gantry lamps over the start line, lit during the countdown.
function drawStartLights(ctx, race) {
  const lights = race.lights;
  if (!lights) return;
  const s0 = race.track.at(0);
  ctx.save();
  ctx.translate(s0.x, s0.y);
  ctx.rotate(s0.angle);
  ctx.fillStyle = '#0b0e13';
  rr(ctx, -40, -31, 27, 62, 5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  for (let i = 0; i < 3; i++) {
    const lit = lights === 4 ? 'green' : i < lights ? 'red' : 'off';
    ctx.fillStyle = lit === 'red' ? '#ff2d2d' : lit === 'green' ? '#2ee66b' : '#2a2f37';
    if (lit !== 'off') {
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 16;
    }
    ctx.beginPath();
    ctx.arc(-26.5, -19 + i * 19, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}

let minimapCache = null;
function minimapPath(track, w, h) {
  if (minimapCache && minimapCache.track === track) return minimapCache.path;
  const path = new Path2D();
  const sx = w / WORLD_W, sy = h / WORLD_H;
  for (let i = 0; i <= track.count; i += 3) {
    const s = track.at(i);
    if (i === 0) path.moveTo(s.x * sx, s.y * sy);
    else path.lineTo(s.x * sx, s.y * sy);
  }
  path.closePath();
  minimapCache = { track, path };
  return path;
}

// The racing HUD: lap counter, clocks, position, speed gauge, minimap, banners.
export function drawHUD(ctx, race, view, now) {
  const { w, h } = view;
  const p = race.player;

  // Lap and clocks, top left.
  panel(ctx, 18, 16, 252, 104);
  text(ctx, `LAP ${Math.min(p.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 34, 44, 34, 900);
  text(ctx, `TIME ${formatTime(race.raceTime)}`, 34, 76, 19, 700, '#dbe7f5');
  text(ctx, `LAST ${formatTime(p.lastLap)}   BEST ${formatTime(p.bestLap)}`, 34, 100, 15, 600, '#9fb4cc');

  // Position and gap, bottom left.
  panel(ctx, 18, h - 104, 212, 88);
  text(ctx, `P${p.position}`, 34, h - 66, 44, 900, '#ffd23f');
  text(ctx, `/ ${race.cars.length}`, 118, h - 60, 20, 700, '#dbe7f5');
  const gap = race.gapToLeader(p);
  text(ctx, p.position === 1 ? 'LEADER' : `GAP +${gap.toFixed(1)}s`, 34, h - 34, 16, 700, '#9fb4cc');

  // Speed gauge, bottom right: arc plus a big digital readout.
  const gx = w - 128, gy = h - 96;
  panel(ctx, w - 246, h - 140, 228, 124);
  const ratio = Math.min(1, Math.abs(p.vf) / 575);
  ctx.lineWidth = 11;
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.arc(gx, gy, 62, Math.PI * 0.85, Math.PI * 2.15);
  ctx.stroke();
  const hue = 130 - ratio * 130;
  ctx.strokeStyle = `hsl(${hue}, 85%, 55%)`;
  ctx.beginPath();
  ctx.arc(gx, gy, 62, Math.PI * 0.85, Math.PI * 0.85 + ratio * Math.PI * 1.3);
  ctx.stroke();
  text(ctx, String(p.kmh), gx, gy - 6, 46, 900, '#ffffff', 'center');
  text(ctx, 'km/h', gx, gy + 26, 15, 700, '#9fb4cc', 'center');
  if (p.surface === 'grass') text(ctx, 'OFF TRACK', gx, gy + 48, 13, 800, '#ffb020', 'center');

  // Minimap, top right.
  const mw = 238, mh = 170, mx = w - mw - 18, my = 16;
  panel(ctx, mx, my, mw, mh);
  ctx.save();
  ctx.translate(mx + 9, my + 9);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.stroke(minimapPath(race.track, mw - 18, mh - 18));
  const sx = (mw - 18) / WORLD_W, sy = (mh - 18) / WORLD_H;
  const s0 = race.track.at(0);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(s0.x * sx - s0.nx * 6, s0.y * sy - s0.ny * 6);
  ctx.lineTo(s0.x * sx + s0.nx * 6, s0.y * sy + s0.ny * 6);
  ctx.stroke();
  for (const car of race.cars) {
    if (car.isPlayer) continue;
    ctx.fillStyle = car.livery.body;
    ctx.beginPath(); ctx.arc(car.x * sx, car.y * sy, 3.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(p.x * sx, p.y * sy, 5.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = p.livery.body;
  ctx.beginPath(); ctx.arc(p.x * sx, p.y * sy, 3.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  text(ctx, 'APEX RIDGE', mx + mw / 2, my + mh - 13, 12, 800, '#9fb4cc', 'center');

  // Countdown number and GO flash, centre screen.
  if (race.state === 'countdown') {
    const n = race.countdownNumber;
    const frac = race.countdownT - Math.floor(race.countdownT);
    const scale = 1 + (1 - frac) * 0.12;
    ctx.save();
    ctx.translate(w / 2, h / 2 - 158);
    ctx.scale(scale, scale);
    text(ctx, String(n), 0, 0, 150, 900, '#ffffff', 'center');
    ctx.restore();
    text(ctx, 'GET READY', w / 2, h / 2 - 82, 24, 800, '#ffd23f', 'center');
  } else if (race.state === 'racing' && race.raceTime < 0.9) {
    text(ctx, 'GO!', w / 2, h / 2 - 158, 120, 900, '#2ee66b', 'center');
  }

  // Banners: FINAL LAP, FINISH!, WRONG WAY.
  if (race.banner && race.raceTime < race.banner.until) {
    const color = race.banner.text === 'FINISH!' ? '#2ee66b' : '#ffd23f';
    text(ctx, race.banner.text, w / 2, 120, 54, 900, color, 'center');
  }
  if (p.wrongWay && race.state === 'racing' && Math.floor(now * 3) % 2 === 0) {
    text(ctx, 'WRONG WAY!', w / 2, 120, 44, 900, '#ff4040', 'center');
  }

  // Speed streaks at the frame edges when the car is really moving.
  if (ratio > 0.72 && race.state === 'racing') {
    ctx.strokeStyle = `rgba(255,255,255,${((ratio - 0.72) * 0.5).toFixed(3)})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const side = i % 2 === 0 ? 0 : 1;
      const y = ((i * 173 + Math.floor(now * 900)) % h);
      const len = 40 + (i % 4) * 18;
      ctx.beginPath();
      ctx.moveTo(side ? w - 8 : 8, y);
      ctx.lineTo(side ? w - 8 - len : 8 + len, y);
      ctx.stroke();
    }
  }
  drawVignette(ctx, view);
}

function drawVignette(ctx, view) {
  const g = ctx.createRadialGradient(view.w / 2, view.h / 2, view.h * 0.42, view.w / 2, view.h / 2, view.h * 0.95);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(4,8,14,0.30)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, view.w, view.h);
}

// The whole circuit fitted to the screen, shared by title and results.
function drawFittedTrack(ctx, race, trackCanvas, view) {
  const scale = Math.min(view.w / WORLD_W, view.h / WORLD_H);
  const ox = (view.w - WORLD_W * scale) / 2;
  const oy = (view.h - WORLD_H * scale) / 2 - 24;
  ctx.fillStyle = '#16241a';
  ctx.fillRect(0, 0, view.w, view.h);
  ctx.setTransform(scale, 0, 0, scale, ox, oy);
  ctx.drawImage(trackCanvas, 0, 0);
  for (const car of race.cars) drawCar(ctx, car);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return { scale, ox, oy };
}

export function drawTitle(ctx, race, trackCanvas, view, now) {
  drawFittedTrack(ctx, race, trackCanvas, view);
  const g = ctx.createLinearGradient(0, 0, 0, view.h);
  g.addColorStop(0, 'rgba(6,10,16,0.62)');
  g.addColorStop(0.45, 'rgba(6,10,16,0.18)');
  g.addColorStop(1, 'rgba(6,10,16,0.72)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, view.w, view.h);

  text(ctx, 'APEX RIDGE', view.w / 2, 106, 90, 900, '#ffffff', 'center');
  text(ctx, 'G R A N D   P R I X', view.w / 2, 164, 34, 800, '#ffd23f', 'center');
  text(ctx, '4 LAPS · 6 DRIVERS · ONE WINNER', view.w / 2, 202, 18, 700, '#dbe7f5', 'center');

  if (Math.floor(now * 1.6) % 2 === 0) {
    text(ctx, 'PRESS ENTER OR CLICK TO RACE', view.w / 2, view.h - 200, 30, 900, '#2ee66b', 'center');
  }
  panel(ctx, view.w / 2 - 330, view.h - 138, 660, 104);
  text(ctx, 'W / ↑  accelerate      S / ↓  brake & reverse      A D / ← →  steer', view.w / 2, view.h - 106, 17, 700, '#e8f1fb', 'center');
  text(ctx, 'SPACE  handbrake drift      R  back on track      P  pause', view.w / 2, view.h - 78, 17, 700, '#e8f1fb', 'center');
  text(ctx, 'Mouse or touch: hold to drive, move to steer', view.w / 2, view.h - 50, 16, 600, '#9fb4cc', 'center');
  drawVignette(ctx, view);
}

export function drawResults(ctx, race, trackCanvas, view) {
  drawFittedTrack(ctx, race, trackCanvas, view);
  ctx.fillStyle = 'rgba(6,10,16,0.66)';
  ctx.fillRect(0, 0, view.w, view.h);

  const p = race.player;
  const headline = p.position === 1 ? 'VICTORY!' : `${race.standings[0].name} WINS`;
  text(ctx, headline, view.w / 2, 84, 58, 900, p.position === 1 ? '#2ee66b' : '#ffffff', 'center');
  text(ctx, `YOU FINISHED P${p.position} OF ${race.cars.length}`, view.w / 2, 126, 20, 800, '#ffd23f', 'center');

  const pw = 680, ph = 330, px = (view.w - pw) / 2, py = 158;
  panel(ctx, px, py, pw, ph);
  text(ctx, 'POS', px + 36, py + 30, 15, 800, '#9fb4cc');
  text(ctx, 'DRIVER', px + 104, py + 30, 15, 800, '#9fb4cc');
  text(ctx, 'TIME / GAP', px + 360, py + 30, 15, 800, '#9fb4cc');
  text(ctx, 'BEST LAP', px + 540, py + 30, 15, 800, '#9fb4cc');

  race.standings.forEach((car, i) => {
    const y = py + 66 + i * 42;
    if (car.isPlayer) {
      rr(ctx, px + 14, y - 18, pw - 28, 36, 8);
      ctx.fillStyle = 'rgba(255,210,63,0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,210,63,0.55)';
      ctx.stroke();
    }
    text(ctx, String(i + 1), px + 36, y, 21, 900, i === 0 ? '#ffd23f' : '#ffffff');
    ctx.fillStyle = car.livery.body;
    rr(ctx, px + 78, y - 8, 20, 16, 3);
    ctx.fill();
    text(ctx, car.name, px + 110, y, 20, 800);
    const timeStr = car.finished
      ? (i === 0 ? formatTime(car.finishTime) : `+${(car.finishTime - race.standings[0].finishTime).toFixed(1)}s`)
      : `+${race.gapToLeader(car).toFixed(1)}s`;
    text(ctx, timeStr, px + 360, y, 19, 700, '#dbe7f5');
    text(ctx, formatTime(car.bestLap), px + 540, y, 19, 700, '#dbe7f5');
  });

  text(ctx, 'ENTER — RACE AGAIN        ESC — TITLE SCREEN', view.w / 2, py + ph + 44, 19, 800, '#2ee66b', 'center');
  drawVignette(ctx, view);
}

export function drawPaused(ctx, view) {
  ctx.fillStyle = 'rgba(6,10,16,0.55)';
  ctx.fillRect(0, 0, view.w, view.h);
  text(ctx, 'PAUSED', view.w / 2, view.h / 2 - 16, 56, 900, '#ffffff', 'center');
  text(ctx, 'P or ESC to resume', view.w / 2, view.h / 2 + 30, 20, 700, '#dbe7f5', 'center');
}
