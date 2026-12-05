// face.js: the jelly's personality layer: blinking, gaze, idle moods (owner: character agent).
// The face is painted into the texture (eyes, mouth, cheeks on the +Z side of the bell). This module
// may add child meshes to the jelly group (e.g. eyelids or highlights over the painted eyes) and
// returns small pose offsets that main.js adds on top of the brain's pose.
import * as THREE from 'three';

/**
 * @param {THREE.Group} jellyGroup the group main.js moves and rotates (child meshes follow it)
 * @param {THREE.Mesh} jellyMesh the textured jelly mesh (read-only for this module)
 * @returns {{update(dt, ctx): {yaw: number, tilt: number, squash: number}}}
 *   ctx = {time, J (brain output), pointer: {active, pos: Vector3}, events, size}
 */
export function makeFace(jellyGroup, jellyMesh) {
  return {
    update() { return { yaw: 0, tilt: 0, squash: 1 }; },
  };
}
