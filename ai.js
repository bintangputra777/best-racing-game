// ai.js - the rival drivers. Each one steers by pure pursuit toward a point on
// the racing line ahead of it, brakes to the corner speed the track precomputed,
// and sidesteps when a car ahead blocks the line. A gentle rubber band (set by
// the race) keeps the field close without making the rivals unbeatable.

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

export class Driver {
  // skill: 0.90..1.0 of the track's corner speeds. lineBias: a personal offset
  // from the ideal line, so rivals do not all trace the same ribbon.
  constructor(skill, lineBias, reaction) {
    this.skill = skill;
    this.lineBias = lineBias;
    this.reaction = reaction; // seconds before this driver launches at GO
    this.avoidShift = 0;
  }

  // Produce one frame of input for `car`. `band` is the rubber-band factor
  // (1 = neutral) and `time` the race clock, which drives a small per-driver
  // pace wobble so gaps breathe and overtakes happen instead of a procession.
  // Returns { throttle, brake, steer, handbrake }.
  drive(car, track, others, band, time = 0) {
    const speed = Math.abs(car.vf);
    const lookaheadPx = 70 + speed * 0.62;
    const lookIdx = car.sampleIndex + Math.round(lookaheadPx / track.ds);
    const lineSample = track.at(lookIdx);

    // Avoidance: a car just ahead on our line pushes our target sideways.
    let shift = 0;
    let paceCap = Infinity;
    for (const other of others) {
      if (other === car) continue;
      const aheadPx = (other.progress - car.progress) * track.ds;
      if (aheadPx < -10 || aheadPx > 120) continue;
      const latGap = other.lateral - car.lateral;
      if (Math.abs(latGap) > 30) continue;
      const dir = latGap >= 0 ? -1 : 1;
      shift = dir * 36;
      if (aheadPx < 52) paceCap = Math.abs(other.vf) * 1.03 + 6;
    }
    this.avoidShift += (shift - this.avoidShift) * 0.12;

    let targetLat = lineSample.line + this.lineBias + this.avoidShift;
    targetLat = clamp(targetLat, -track.halfWidth + 16, track.halfWidth - 16);
    if (Math.abs(car.lateral) > track.halfWidth + 26) targetLat = 0; // recover to the road

    const target = track.pointAt(lookIdx, targetLat);
    const toTarget = Math.atan2(target.y - car.y, target.x - car.x);
    const headingError = wrapAngle(toTarget - car.angle);
    const steer = clamp(headingError * 2.1, -1, 1);

    // Corner speed: the slowest precomputed speed over the braking window.
    let targetSpeed = Infinity;
    const window = 16 + Math.round(speed / 26);
    for (let k = 0; k <= window; k++) {
      const s = track.at(car.sampleIndex + k);
      if (s.speed < targetSpeed) targetSpeed = s.speed;
    }
    targetSpeed *= this.skill * band;
    targetSpeed *= 1 + 0.013 * Math.sin(time * 0.63 + this.reaction * 23.7);
    if (Math.abs(car.lateral) > track.halfWidth + 26) targetSpeed *= 0.66;
    targetSpeed = Math.min(targetSpeed, paceCap);

    let throttle = 0, brake = 0;
    if (speed < targetSpeed - 3) throttle = clamp((targetSpeed - speed) / 55, 0.3, 1);
    else if (speed > targetSpeed + 7) brake = clamp((speed - targetSpeed) / 75, 0.35, 1);
    else throttle = 0.45;

    // A sharp heading error at speed means we are pointing at the scenery:
    // lift off and let the grip bring the nose back.
    if (Math.abs(headingError) > 0.85 && speed > 190) {
      throttle = 0;
      brake = Math.max(brake, 0.5);
    }

    return { throttle, brake, steer, handbrake: false };
  }
}
