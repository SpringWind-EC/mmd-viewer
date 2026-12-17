// Reconstruct one continuous set of Manual JSON tracks. Render workers only
// divide the output frame range, so no velocity or pose is reset at a cut.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { Quaternion } from "three";
import { makeRig, passage, readVmd } from "./helpers/motion-rig.mjs";
import { buildMotionTracks } from "../src/engine/MotionTracks.ts";

const dir = "test-results/qieqie-full/";
mkdirSync(dir, { recursive: true });
const cuts = [0,1920,3840,5762];
const read = name => JSON.parse(readFileSync(dir+name));
const save = (name,data) => writeFileSync(dir+name, JSON.stringify(data));
const readRows = name => JSON.parse(gunzipSync(readFileSync(dir+name+".json.gz")));
const saveRows = (name,data) => writeFileSync(dir+name+".json.gz",gzipSync(JSON.stringify(data)));

// Bound the rotation error of each fitted spline on the 30 Hz grid. Adding
// a control changes adjacent tangents, so re-evaluate the whole channel.
function fitTurns(name, values, degrees) {
  const last = values.length - 1;
  const keys = new Set([0,1,last]);
  const poses = values.map(q=>new Quaternion(...q).normalize());
  for (let i=6;i<last;i+=6) keys.add(i);
  while (true) {
    const indices = [...keys].sort((a,b)=>a-b);
    const curve = buildMotionTracks({
      keyframes: indices.map(i=>({time:i/30,bones:{[name]:values[i]}}))
    });
    const before = keys.size;
    for (let j=1;j<indices.length;j++) {
      let peak = degrees*Math.PI/180, candidate;
      for (let i=indices[j-1]+1;i<indices[j];i++) {
        const d = poses[i].angleTo(curve.sample(name,i/30).rotation);
        if (d>peak) { peak=d; candidate=i; }
      }
      if (candidate!==undefined) keys.add(candidate);
    }
    if (before===keys.size) return indices;
  }
}

function build() {
  const input = readVmd("public/NoCommercial.vmd");
  if (input.reduce((n,k)=>Math.max(n,k.frameNum),0)!==cuts.at(-1)-1) throw Error("Unexpected duration");
  const source = passage(input,0,cuts.at(-1)-1);
  const rows = source.keyframes;
  // Blender starts in the dance. Do not flash the calibration pose for 33 ms.
  rows[0] = {...rows[1],time:0};
  const frames = rows.map(({time})=>({time,bones:{},positions:{},channels:{bones:[],positions:[]}}));
  const counts={};
  for (const name of new Set(input.map(k=>k.boneName))) {
    const values = rows.map(k=>k.bones[name]);
    const translations = rows.map(k=>k.positions[name]);
    if (values.some(q=>Math.hypot(q[0],q[1],q[2])>1e-5)) {
      // Retain the full resolution of the load-bearing chains. Even a
      // tiny controller change can alter the final CCD iteration.
      const indices = /下半身|足|ひざ/.test(name) ? rows.keys()
        : fitTurns(name,values,/指/.test(name) ? .08 : .015);
      for (const i of indices) {
        frames[i].bones[name]=values[i];
        frames[i].channels.bones.push(name);
        counts[name]=(counts[name]??0)+1;
      }
    }
    // Omit sub-0.00003 unit translation noise on rotational joints.
    if (translations.some(p=>Math.hypot(...p)>3e-5)) {
      translations.forEach((p,i)=>{
        frames[i].positions[name]=p;
        frames[i].channels.positions.push(name);
      });
    }
  }
  const motion={duration:source.duration,interpolation:"tracks",rotationMode:"absolute",
    positionMode:"offset",holdFinalPose:true,loop:false,keyframes:frames};
  save("Cyrene-Qieqie.json",motion);
  save("controls.json",counts);
  console.log("Active rotations",Object.keys(counts).length,"keys",Object.values(counts).reduce((a,b)=>a+b));
}

const mode = process.argv[2] ?? "fit";
if (mode==="fit") build();
else if (mode==="reference") {
  const i=Number(process.argv[3]);
  const reference=passage(readVmd("public/NoCommercial.vmd"),cuts[i],cuts[i+1]-1);
  saveRows("ref"+i,makeRig().run(reference,30,false));
} else if (mode==="solve") {
  const rig=makeRig();
  const actual=rig.run(read("Cyrene-Qieqie.json"),30,false);
  if (actual.length!==cuts.at(-1)) throw Error("Incorrect frame count");
  // Low-pass only the camera target, never the motion. Keep small weight
  // shifts visible while allowing room for the long forward and back runs.
  const camera=actual.map((_,i)=>{
    let x=0,z=0,total=0;
    for(let j=-75;j<=75;j++){
      const w=Math.exp(-.5*(j/24)**2);
      const p=actual[Math.max(0,Math.min(actual.length-1,i+j))].p.下半身;
      x+=w*p[0]; z+=w*p[2]; total+=w;
    }
    return [x/total,z/total];
  });
  save("camera.json",camera);
  for(let i=0;i<3;i++)saveRows("solved"+i,actual.slice(cuts[i],cuts[i+1]));
} else if(mode==="check") {
  const {comparePerformance}=await import("./helpers/performance-metrics.mjs");
  let previous;
  const reports=[];
  for(let i=0;i<3;i++){
    const ref=readRows("ref"+i), actual=readRows("solved"+i);
    reports.push(comparePerformance(ref,actual,cuts[i],previous));
    previous={reference:ref.at(-1),actual:actual.at(-1)};
  }
  save("accuracy.json",reports);
  console.log(JSON.stringify(reports));
} else throw Error("Expected fit, reference <part>, solve or check");
