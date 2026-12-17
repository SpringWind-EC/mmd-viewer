// Run from the repository root after all parallel captures have closed their encoders.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { qieqieOutput } from "./physics-timing.mjs";

const dir = resolve(process.argv[2] ?? "test-results/qieqie-full/" + qieqieOutput);
const ffmpeg = process.env.FFMPEG ??
  resolve("test-results/stage1/tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe");
const counts = [1920, 1920, 1922];
const fps = 30, timescale = 15360, ticks = timescale / fps;
const file = "Cyrene-Qieqie.mp4";
const run = (...args) =>
  execFileSync(ffmpeg, ["-nostdin", "-loglevel", "error", "-xerror", "-y", ...args], {
    cwd: dir, encoding: "utf8", windowsHide: true, maxBuffer: 4 * 1024 * 1024,
  });
const write = (name, contents) => writeFileSync(resolve(dir, name), contents);

// Check presentation timestamps in the MP4 clock. Packet order can differ from
// presentation order with B-frames, but decoded images must arrive in order.
function check(log, count, encoded) {
  assert.match(log, /^#tb 0: 1\/15360\s*$/m);
  assert.match(log, /^#dimensions 0: 1920x1080\s*$/m);
  const rows = log.split(/\r?\n/).filter(s => s.startsWith("0,")).map(s => s.split(/,\s*/));
  assert.equal(rows.length, count);
  if (encoded) rows.sort((a, b) => Number(a[2]) - Number(b[2]));
  for (const [i, row] of rows.entries()) {
    assert.equal(Number(row[2]), i * ticks, "Wrong presentation timestamp at frame " + i);
    assert.equal(Number(row[3]), ticks, "Wrong duration at frame " + i);
  }
  return rows.map(row => row[5]);
}

const sheets = {};
const inputs = [];
const joins = [];
let total = 0;
for (const [part, count] of counts.entries()) {
  const name = `part${part}.mp4`;
  const packets = run("-copyts", "-i", name, "-map", "0:v:0", "-c", "copy", "-f", "framecrc", "-");
  check(packets, count, true);
  inputs.push(`file '${name}'`);
  if (part > 0) {
    joins.push(total);
    sheets[`join-${total}.jpg`] = Array.from({ length: 8 }, (_, i) => total - 4 + i);
  }
  const samples = Array.from({ length: 24 }, (_, i) => total + Math.round((count - 1) * i / 23));
  sheets[`part${part}-a.jpg`] = samples.slice(0, 12);
  sheets[`part${part}-b.jpg`] = samples.slice(12);
  total += count;
}
write("parts.ffconcat", ["ffconcat version 1.0", ...inputs, ""].join("\n"));
run("-f", "concat", "-safe", "1", "-i", "parts.ffconcat", "-map", "0:v:0", "-c:v", "copy",
  "-an", "-movflags", "+faststart", "-video_track_timescale", String(timescale), file);

// A single decode feeds the overview sheets, boundary close-ups and checksums.
// No frame-rate conversion is allowed to mask gaps or duplicate timestamps.
const outputs = [];
for (const [name, frames] of Object.entries(sheets)) {
  const select = frames.map(f => `eq(n,${f})`).join("+");
  const vf = `select='${select}',scale=480:270:flags=lanczos,tile=4x${frames.length / 4}`;
  outputs.push("-map", "0:v:0", "-vf", vf, "-frames:v", "1", "-q:v", "2", "-update", "1", name);
}
const decoded = run("-copyts", "-i", file, "-map", "0:v:0", "-fps_mode", "passthrough",
  "-enc_time_base", "demux", "-f", "framecrc", "-", ...outputs);
const hashes = check(decoded, total, false);
const adjacentDuplicates = hashes.filter((value, i) => i && value === hashes[i-1]).length;
assert.equal(adjacentDuplicates, 0, "Repeated decoded frames");
for (const name of Object.keys(sheets)) assert.ok(statSync(resolve(dir, name)).size > 0);
const seams = joins.map(frame => {
  const crc = hashes.slice(frame - 4, frame + 4);
  assert.equal(new Set(crc).size, 8, "Repeated decoded image near frame " + frame);
  return { frame, seconds: frame / fps, firstFrame: frame - 4, crc };
});
const report = {
  file, bytes: statSync(resolve(dir, file)).size, counts, fps, timescale, ticks,
  width: 1920, height: 1080, decodedFrames: hashes.length, durationSeconds: hashes.length / fps,
  timestampErrors: 0, decodeErrors: 0, adjacentDuplicates, seams, sheets,
};
write("merge.json", JSON.stringify(report, null, 2) + "\n");
console.log(file, report.decodedFrames, "frames checked,", report.durationSeconds, "seconds");
