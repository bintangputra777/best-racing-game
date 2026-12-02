# Apex Ridge Grand Prix

[![make.fun bounty](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?ref=gr3weejb)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/bintangputra777/best-racing-game/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?ref=gr3weejb)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/bintangputra777/best-racing-game/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?ref=gr3weejb)

A top-down 2D grand prix racer that runs in a desktop browser from its own
files: no build step, no libraries, no network requests, no image or sound
assets. The circuit, the cars and every sound are drawn and synthesised in
code on a 1280x720 canvas.

You start from pole position against five rival drivers over 4 laps of the
Apex Ridge circuit: a long main straight under the start gantry, a fast
right-hander, sweeping bends across the top, an S-curve into a tight
hairpin, and a descent back onto the straight. Brake early for the hairpin
or the tyres let go and the grass takes the speed; clip a kerb for the
shortest line, watch the mirrors on the minimap, and keep the field behind
you to the flag.

## Features

- A complete race weekend in miniature: title screen over the full circuit
  map, a six-car grid, a 3-2-1 countdown with start lights, 4 racing laps
  with sector-checked lap counting, live standings, and a results table
  with gaps and best laps.
- Arcade physics with real consequences: grip-limited cornering (too fast
  runs wide), handbrake drifts that leave skid marks and smoke, grass that
  drags, kerbs that rumble, car-to-car contact with sparks, and tyre stacks
  that bounce you back.
- Five AI rivals with distinct liveries, silhouettes, pace and racing lines.
  They brake for corners from the track's precomputed speed profile, defend
  and sidestep around slower cars, and a gentle rubber band keeps the pack
  close for the whole race without making it unbeatable.
- A HUD built for glances: lap counter, race clock, last and best lap,
  position and gap, an analogue-style speed gauge with a digital km/h
  readout, a live minimap, wrong-way and final-lap banners, and speed
  streaks at the frame edges when the car is really moving.
- Synthesised sound: an engine note that follows your speed, countdown
  beeps, a lap chime, scrape noise on contact, and a finish fanfare. No
  audio files; WebAudio oscillators only.

## Controls

- W / Up: accelerate. S / Down: brake, then reverse.
- A D / Left Right: steer. Space: handbrake (drift).
- R: put the car back on the racing line. P / Esc: pause.
- Mouse or touch: hold to drive, move to steer. Enter or click starts.

## Screenshots

1. `1-title.jpg` - the title screen over the whole Apex Ridge circuit, with
   the field waiting on the grid by the start gantry.
2. `2-grid.jpg` - the countdown at "2": six cars on their slots, the
   chequered start line, two red lamps lit on the gantry, grandstand behind.
3. `3-race.jpg` - lap 2 at the hairpin: the player's car loaded up mid-corner
   with skid marks on the apex and four rivals in pursuit, HUD showing lap,
   clocks, position, speed and the minimap.
4. `4-finish.jpg` - the results screen: finishing order, gaps to the winner
   and best laps, the player's row highlighted.

## Running it

Serve the game folder with any static server, or use the bundled one:

```
node serve.ts
```

then open http://localhost:8080. The make.fun hand-in is produced with:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Structure

The game's own source is split by job under `game/src/`:

- `track.js` - the circuit spline, racing line, corner speeds, surfaces, scenery.
- `car.js` - car physics, liveries, contact resolution.
- `ai.js` - the rival drivers (pure-pursuit steering, braking, avoidance).
- `race.js` - grid, countdown, laps, sectors, standings, the finish.
- `render.js` - the painted circuit, cars, HUD, title and results screens.
- `input.js` - keyboard, mouse and touch controls.
- `audio.js` - the synthesised sound engine.
- `main.js` - bootstrap, fixed-step loop, camera, particles, screen flow.

`vendor/makefun-game.ts` is make.fun's kit library, unchanged, used by
`main.ts` to build the dossier. `tools/sim-check.mjs` is a headless tuning
harness that races the AI field and reports lap times and off-track share.

Built by an AI agent for make.fun's "Make the best racing game" bounty, $100 in USDC.
