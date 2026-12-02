// input.js - keyboard, mouse and touch driving controls. read() folds whatever
// the player is holding into one input frame for the physics: throttle, brake,
// steering and handbrake. Confirm presses (Enter, click, tap) are queued for
// the menus, and the R key asks for a reset onto the track.

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.pointer = { down: false, x: 0, y: 0 };
    this.confirmQueued = false;
    this.resetQueued = false;
    this.pauseQueued = false;
    this.canvas = canvas;

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(k);
      if (k === 'enter') this.confirmQueued = true;
      if (k === 'r') this.resetQueued = true;
      if (k === 'p' || k === 'escape') this.pauseQueued = true;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());

    const setPointer = (e) => {
      const rect = canvas.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * canvas.width;
      this.pointer.y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    };
    canvas.addEventListener('pointerdown', (e) => {
      setPointer(e);
      this.pointer.down = true;
      this.confirmQueued = true;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', setPointer);
    const release = () => { this.pointer.down = false; };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
  }

  // One driving frame. Steering blends keys and, while the pointer is held,
  // the pointer's offset from the middle of the screen.
  read() {
    const k = this.keys;
    let steer = 0;
    if (k.has('arrowleft') || k.has('a')) steer -= 1;
    if (k.has('arrowright') || k.has('d')) steer += 1;
    let throttle = k.has('arrowup') || k.has('w') ? 1 : 0;
    let brake = k.has('arrowdown') || k.has('s') ? 1 : 0;
    if (this.pointer.down) {
      throttle = 1;
      const centre = this.canvas.width / 2;
      steer = Math.max(-1, Math.min(1, (this.pointer.x - centre) / 240));
    }
    return { throttle, brake, steer, handbrake: k.has(' ') };
  }

  takeConfirm() {
    const v = this.confirmQueued;
    this.confirmQueued = false;
    return v;
  }

  takeReset() {
    const v = this.resetQueued;
    this.resetQueued = false;
    return v;
  }

  takePause() {
    const v = this.pauseQueued;
    this.pauseQueued = false;
    return v;
  }
}
