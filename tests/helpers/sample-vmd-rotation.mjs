// Offline authoring/QA helper. Split VMD bones can contain sparse keyframes.
import * as THREE from 'three';
import { vmdRotationToViewer } from './vmd-coordinates.mjs';

export function sampleVmdRotation(source, boneName, frame) {
  const keys = source.bones[boneName];
  if (!keys?.length) throw new Error(`Missing VMD rotation keys for ${boneName}`);
  const rotation = key => new THREE.Quaternion(...vmdRotationToViewer(key.rotation)).normalize();
  if (frame <= keys[0].frame) return rotation(keys[0]);
  if (frame >= keys.at(-1).frame) return rotation(keys.at(-1));
  let lo = 0;
  let hi = keys.length - 1;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (keys[mid].frame <= frame) lo = mid;
    else hi = mid;
  }
  if (keys[lo].frame === frame) return rotation(keys[lo]);
  const fraction = (frame - keys[lo].frame) / (keys[hi].frame - keys[lo].frame);
  return rotation(keys[lo]).slerp(rotation(keys[hi]), fraction);
}
