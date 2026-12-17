import type { Quaternion, SkinnedMesh, Vector3 } from "three";
import { buildMotionTracks, type MotionData } from "./MotionTracks";

export class MotionPlayer {
  motion: MotionData | null = null;
  restPose: Record<string, Quaternion> = {};
  restPosition: Record<string, Vector3> = {};
  startTime = 0;
  private tracks?: ReturnType<typeof buildMotionTracks>;

  constructor(public mesh: SkinnedMesh) {
    for (const bone of mesh.skeleton.bones) {
      this.restPose[bone.name] = bone.quaternion.clone();
      this.restPosition[bone.name] = bone.position.clone();
    }
  }

  resetToRestPose() {
    for (const bone of this.mesh.skeleton.bones) {
      bone.quaternion.copy(this.restPose[bone.name]);
      bone.position.copy(this.restPosition[bone.name]);
    }
    this.mesh.updateMatrixWorld(true);
  }

  loadMotion(motion: MotionData) {
    this.resetToRestPose();
    this.tracks = buildMotionTracks(motion, this);
    this.motion = motion;
    this.startTime = performance.now();
  }

  update(elapsedSeconds?: number) {
    if (!this.motion || !this.tracks || this.tracks.duration <= 0) return;
    const elapsed = Math.max(0, elapsedSeconds ?? (performance.now() - this.startTime) / 1000);
    const { duration } = this.tracks;
    const time = this.motion.loop ? elapsed % duration : Math.min(elapsed, duration);

    // Undo the previous PMX solve before applying this frame's controllers.
    this.resetToRestPose();
    for (const name of this.tracks.names) {
      const bone = this.mesh.skeleton.getBoneByName(name);
      if (!bone) continue;
      const { rotation, position } = this.tracks.sample(name, time);
      bone.quaternion.multiply(rotation);
      bone.position.add(position);
    }
    this.mesh.updateMatrixWorld(true);
  }
}
