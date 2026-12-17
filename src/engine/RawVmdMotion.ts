import * as THREE from "three";

type VmdBoneFrame = {
  boneName: string;
  frame: number;
  time?: number;
  position: [number, number, number];
  rotation: [number, number, number, number];
};

type RawVmdJson = {
  metadata?: {
    fps?: number;
  };
  boneFrames?: VmdBoneFrame[];
};

function isFiniteVec3(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 3 &&
    value.slice(0, 3).every((item) => typeof item === "number" && Number.isFinite(item))
  );
}

function isFiniteQuat(value: unknown): value is [number, number, number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 4 &&
    value.slice(0, 4).every((item) => typeof item === "number" && Number.isFinite(item))
  );
}

export function isRawVmdJson(value: unknown): value is RawVmdJson {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as RawVmdJson;

  return (
    Array.isArray(candidate.boneFrames) &&
    candidate.boneFrames.every((frame) => {
      return (
        frame &&
        typeof frame.boneName === "string" &&
        typeof frame.frame === "number" &&
        isFiniteVec3(frame.position) &&
        isFiniteQuat(frame.rotation)
      );
    })
  );
}

function frameTime(frame: VmdBoneFrame, fps: number) {
  return typeof frame.time === "number" ? frame.time : frame.frame / fps;
}

function normalizeQuat(values: [number, number, number, number]) {
  const quat = new THREE.Quaternion(
    values[0],
    values[1],
    values[2],
    values[3]
  ).normalize();

  return [quat.x, quat.y, quat.z, quat.w] as [number, number, number, number];
}

// Preserve the source's exact frame times and per-bone keys. Rounding to
// milliseconds or inventing samples at other bones' keys changes the curve.
export function rawVmdJsonToMotion(raw: RawVmdJson) {
  const fps = raw.metadata?.fps ?? 30;
  const timeline = new Map<number, {
    time: number;
    bones: Record<string, [number, number, number, number]>;
    positions: Record<string, [number, number, number]>;
  }>();
  for (const frame of raw.boneFrames ?? []) {
    const time = frameTime(frame, fps);
    const key = timeline.get(time) ?? { time, bones: {}, positions: {} };
    key.bones[frame.boneName] = normalizeQuat(frame.rotation);
    key.positions[frame.boneName] = [...frame.position];
    timeline.set(time, key);
  }
  const keyframes = [...timeline.values()].sort((a, b) => a.time - b.time);
  return {
    duration: keyframes.at(-1)?.time ?? 0,
    loop: false,
    holdFinalPose: true,
    rotationMode: "absolute" as const,
    positionMode: "offset" as const,
    sourceFormat: "raw-vmd-json" as const,
    keyframes,
  };
}
