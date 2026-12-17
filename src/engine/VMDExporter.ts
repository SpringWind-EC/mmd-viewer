import Encoding from "encoding-japanese";
import { buildMotionTracks, type MotionData, type RestPose } from "./MotionTracks";

const fps = 30;
const recordBytes = 15 + 4 + 7 * 4 + 64;
// Linear X/Y/Z/rotation between baked samples. The other three rows
// repeat the control points shifted by one byte per VMD block.
const interpolation = new Uint8Array(64);
const points = [20, 20, 20, 20, 20, 20, 20, 20, 107, 107, 107, 107, 107, 107, 107, 107];
for (let i = 0; i < 4; i++) interpolation.set(points.slice(i), 16 * i);

export class VMDExporter {
  static export(motion: MotionData, rest?: RestPose): Uint8Array {
    if (!Array.isArray(motion.keyframes)) {
      throw new Error("VMD export failed: motion.keyframes is missing");
    }
    const tracks = buildMotionTracks(motion, rest);
    // Include the first frame on or after the end so that a fractional
    // final interval never truncates the target. Sample each frame once.
    const last = Math.ceil(tracks.duration * fps - 1e-8);
    const count = (last + 1) * tracks.names.size;
    if (!Number.isSafeInteger(count) || count < 0 || count > 0xffffffff) {
      throw new Error("Invalid VMD motion length");
    }
    const bytes = new Uint8Array(54 + count * recordBytes + 5 * 4);
    const view = new DataView(bytes.buffer);
    const ascii = new TextEncoder();
    bytes.set(ascii.encode("Vocaloid Motion Data 0002"));
    bytes.set(ascii.encode("AI Motion"), 30);
    view.setUint32(50, count, true);
    const channels = Array.from(tracks.names, name => {
      const encoded = Encoding.convert(name, { to: "SJIS", type: "array" }) as number[];
      if (encoded.length > 15) throw new Error(`VMD bone name exceeds 15 bytes: ${name}`);
      return { name, encoded };
    });
    // Resolve the body once per time, keeping the file in bone-major order.
    for (let frame = 0; frame <= last; frame++) {
      for (const [i, { name, encoded }] of channels.entries()) {
        let offset = 54 + (i * (last + 1) + frame) * recordBytes;
        const { position: p, rotation: q } = tracks.sample(name, Math.min(frame / fps, tracks.duration));
        bytes.set(encoded, offset);
        view.setUint32(offset + 15, frame, true);
        offset += 19;
        // Viewer (right-handed) to MMD (left-handed) at the file boundary.
        for (const value of [p.x, p.y, -p.z, -q.x, -q.y, q.z, q.w]) {
          view.setFloat32(offset, value, true);
          offset += 4;
        }
        bytes.set(interpolation, offset);
      }
    }
    // The zero-filled trailer has empty morph, camera, light, shadow and IK lists.
    return bytes;
  }
}
