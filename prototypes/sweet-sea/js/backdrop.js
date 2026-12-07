// backdrop.js: optional painted worlds behind the creatures (owner: backdrop designer).
// The real desktop app is a transparent overlay, so mode 'none' must draw nothing. Other modes
// render an opaque underwater scene behind everything (an "aquarium mode" / screensaver look).
//
// API (used by main.js):
//   makeBackdrop({ THREE, scene, renderer, camera }) → {
//     modes: [{ id, label }]          // extra background choices shown in the dock (Thai labels)
//     setMode(id)                     // 'none' or one of modes[].id
//     update(dt, { time, hw, hh, floorY, pointer })   // every frame; hw/hh: half screen in world units
//   }
// The camera looks down -Z from z=20 at the z=0 plane where creatures swim; the backdrop should sit
// behind them (negative z, or a full-screen pass drawn first) and never intercept clicks.
export function makeBackdrop() {
  return {
    modes: [],
    setMode() {},
    update() {},
  };
}
