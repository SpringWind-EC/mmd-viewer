import { useEffect, useRef, useState } from "react";
import { Alert, Autocomplete, Button, IconButton, MenuItem, Select, TextField, Tooltip } from "@mui/material";
import { Bug, Camera, ChevronLeft, ChevronRight, Download, Link2, Pin, PinOff, RotateCcw } from "lucide-react";
import { Quaternion, Vector3, type SkinnedMesh } from "three";
import { decodeChoreography } from "../../server/src/choreography";
import { scripts } from "../../tests/helpers/movement-fixtures.mjs";
import type { PlanData } from "../services/api";
import type { Transport } from "../components/Timeline";
import "./devLab.css";

export type Inspector = {
  mesh: SkinnedMesh;
  seek: (seconds: number) => void;
  image: () => string;
};

interface Props {
  inspector: Inspector | null;
  clock: Transport;
  title: string;
  current: PlanData | null;
  model: string;
  load: (plan: PlanData, title: string, time: number) => void;
  error: string | null;
}

const fixtures: Record<string, [string, unknown]> = scripts;
const groups: Record<string, Record<string,string>> = {
  Body: { Head: "頭", Chest: "上半身2", Hips: "下半身", "L wrist": "左手首", "R wrist": "右手首", "L ankle": "左足首D", "R ankle": "右足首D" },
  Feet: { "L knee": "左ひざD", "R knee": "右ひざD", "L ankle": "左足首D", "R ankle": "右足首D", "L toe": "左足先EX", "R toe": "右足先EX" },
  Hands: { "L elbow": "左ひじ", "R elbow": "右ひじ", "L wrist": "左手首", "R wrist": "右手首", "L finger": "左中指３", "R finger": "右中指３" },
};

function readBones(mesh: SkinnedMesh, names: string[]) {
  const data: Record<string, { position: number[]; quaternion: number[] }> = {};
  for (const name of names) {
    const bone = mesh.skeleton.getBoneByName(name);
    if (bone) data[name] = { position: new Vector3().setFromMatrixPosition(bone.matrixWorld).toArray(), quaternion: bone.quaternion.toArray() };
  }
  return data;
}

type Sample = { time: number; title: string; bones: ReturnType<typeof readBones> };

function differences(pose: Sample, pin: Sample | null) {
  const deltas: Record<string, {distance: number; degrees: number}> = {};
  for (const [name, current] of Object.entries(pose.bones)) {
    const before = pin?.bones[name];
    if (!before) continue;
    const distance = new Vector3().fromArray(current.position).distanceTo(new Vector3().fromArray(before.position));
    const rotation = new Quaternion().fromArray(current.quaternion).normalize();
    const degrees = rotation.angleTo(new Quaternion().fromArray(before.quaternion).normalize()) * 180 / Math.PI;
    deltas[name] = { distance, degrees };
  }
  return deltas;
}

function download(filename: string, href: string) {
  const link = document.createElement("a");
  link.download = filename;
  link.href = href;
  link.click();
}

const rates = [30, 60, 120, 180];
export default function DevLab({ inspector, clock, title, current, model, load, error }: Props) {
  const [query] = useState(() => new URLSearchParams(location.search));
  const initialHz = Number(query.get("hz"));
  const [hz, setHz] = useState(rates.includes(initialHz) ? initialHz : 30);
  const [frameInput, setFrameInput] = useState<string | null>(null);
  const [group, setGroup] = useState("Body");
  const [custom, setCustom] = useState<string | null>(null);
  const [pin, setPin] = useState<Sample | null>(null);
  const [pose, setPose] = useState<Sample>({ title, time: 0, bones: {} });
  const [fixture, setFixture] = useState<{ key: string; plan: PlanData } | null>(null);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const initialized = useRef(false);
  const selected = fixture?.plan === current ? fixture.key : "";
  const names = inspector?.mesh.skeleton.bones.map(b => b.name) ?? [];
  const frame = Math.round(pose.time * hz);
  const last = Math.ceil(clock.duration * hz);
  const watched = custom ? { [custom]: custom } : groups[group];
  const delta = differences(pose, pin);

  function sample(bones = Object.values(watched)): Sample {
    return { title, time: clock.time, bones: inspector ? readBones(inspector.mesh, bones) : {} };
  }

  function seek(index: number) {
    if (!inspector || !Number.isFinite(index)) return;
    inspector.seek(Math.min(clock.duration, Math.max(0, Math.round(index) / hz)));
    setFrameInput(null);
    setPose(sample());
  }

  function run(key: string, time = 0) {
    try {
      if (!Object.hasOwn(fixtures, key)) throw Error("Unknown local fixture.");
      const { plan } = decodeChoreography({result:fixtures[key][1]});
      setFixture({ key, plan });
      setMessage("");
      setFrameInput(null);
      load(plan, "Fixture · " + key, time);
    } catch (cause) { setMessage((cause as Error).message); }
  }

  useEffect(() => {
    if (!inspector || initialized.current) return;
    initialized.current = true;
    const key = query.get("fixture");
    const frame = Math.max(0, Math.round(Number(query.get("frame")) || 0));
    if (key) run(key, frame / hz);
  }, [inspector]);

  useEffect(() => {
    if (!inspector) return;
    const refresh = () => setPose(sample());
    refresh();
    const timer = window.setInterval(refresh, 100);
    // Synchronous seek and readback for local Playwright checks, using the live PMX solve.
    const api = {
      listBones: () => names,
      sample: (bones?: string[]) => sample(bones),
      seek: (index: number, rate = 30, bones?: string[]) => {
        if (!Number.isFinite(index) || !Number.isFinite(rate) || rate <= 0) throw Error("Invalid sample point");
        inspector.seek(Math.min(clock.duration, Math.max(0, index / rate)));
        return sample(bones);
      },
    };
    const host = window as Window & { __mmdLab?: typeof api };
    host.__mmdLab = api;
    return () => { window.clearInterval(timer); delete host.__mmdLab; };
  }, [inspector, title, custom, group]);

  function exportReport() {
    const snapshot = sample();
    const report = {
      model, fixture: selected || null, hz, frame: Math.round(snapshot.time * hz), duration: clock.duration,
      positions: "world units, floor Y = -10", rotations: "local quaternion XYZW", ...snapshot,
      baseline: pin && {title: pin.title, time: pin.time, bones: Object.fromEntries(Object.keys(snapshot.bones).map(k => [k,pin.bones[k]]))},
      delta: differences(snapshot, pin),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)], {type:"application/json"}));
    download("pose-" + report.frame + ".json", url);
    URL.revokeObjectURL(url);
  }

  async function copyLink() {
    const params = new URLSearchParams({fixture:selected,frame:String(Math.round(clock.time * hz)),hz:String(hz),model});
    try {
      await navigator.clipboard.writeText(location.origin + "/dev?" + params);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { setMessage("Clipboard unavailable. Open /dev?" + params); }
  }

  return <section className="lab-panel" aria-label="Pose inspector">
    <div className="row between"><h1 className="row"><Bug size={19}/>Pose inspector</h1>
      <span className="eyebrow">Local</span>
    </div>
    <div className="lab-group">
      <div className="row between"><label id="fixture-label">Test motion</label>
        {selected && <div>
          <Tooltip title="Restart fixture"><IconButton size="small" aria-label="Restart fixture" onClick={() => run(selected)}><RotateCcw size={16}/></IconButton></Tooltip>
          <Tooltip title="Copy fixture, frame and model link"><IconButton size="small" aria-label="Copy fixture link" onClick={copyLink}>{copied ? "Copied" : <Link2 size={16}/>}</IconButton></Tooltip>
        </div>}
      </div>
      <Select labelId="fixture-label" size="small" fullWidth displayEmpty disabled={!inspector} value={selected} onChange={e => run(e.target.value)}>
        <MenuItem value="" disabled>Current studio motion</MenuItem>
        {Object.keys(fixtures).map(key => <MenuItem key={key} value={key}>{key}</MenuItem>)}
      </Select>
      <p>{selected ? fixtures[selected][0] : "Choose a local test or load your own JSON in Composer."}</p>
    </div>
    {(message || error) && <Alert severity="warning">{message || error}</Alert>}
    <div className="lab-group">
      <div className="row between"><label htmlFor="lab-frame">Frame / {last}</label><output>{pose.time.toFixed(4)} s</output></div>
      <div className="row frame-step">
        <IconButton aria-label="Previous frame" disabled={!inspector || frame === 0} onClick={() => seek(frame - 1)}><ChevronLeft size={18}/></IconButton>
        <TextField id="lab-frame" type="number" value={frameInput ?? frame} slotProps={{htmlInput:{min:0,max:last}}}
          onChange={e => setFrameInput(e.target.value)}
          onBlur={() => { if (frameInput !== null) seek(Number(frameInput)); }}
          onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}/>
        <IconButton aria-label="Next frame" disabled={!inspector || frame >= last} onClick={() => seek(frame + 1)}><ChevronRight size={18}/></IconButton>
        <Select size="small" inputProps={{"aria-label":"Sample rate"}} value={hz} onChange={e => setHz(Number(e.target.value))}>
          {rates.map(rate => <MenuItem key={rate} value={rate}>{rate} Hz</MenuItem>)}
        </Select>
      </div>
    </div>
    <div className="lab-group">
      <div className="row between">
        <Select size="small" inputProps={{"aria-label":"Bone group"}} value={group} onChange={e => {setCustom(null);setGroup(e.target.value);}}>
          {Object.keys(groups).map(g => <MenuItem key={g} value={g}>{g}</MenuItem>)}
        </Select>
        <Button startIcon={pin ? <PinOff size={15}/> : <Pin size={15}/>} disabled={!inspector} onClick={() => setPin(pin ? null : sample(names))}>{pin ? "Clear baseline" : "Pin baseline"}</Button>
      </div>
      <Autocomplete options={names} value={custom} onChange={(_,name) => setCustom(name)} size="small"
        renderInput={params => <TextField {...params} placeholder="Inspect a PMX bone"/>}/>
      <table aria-label="Solved bone positions">
        <thead><tr><th>Bone</th><th>X</th><th>Y</th><th>Z</th>{pin && <><th>Δ pos</th><th>Δ °</th></>}</tr></thead>
        <tbody>{Object.entries(watched).map(([label,name]) => <tr key={name}>
          <th title={name}>{label}</th>
          {[0,1,2].map(i => <td key={i}>{pose.bones[name]?.position[i].toFixed(2) ?? "—"}</td>)}
          {pin && <><td>{delta[name]?.distance.toFixed(2)}</td><td>{delta[name]?.degrees.toFixed(1)}</td></>}
        </tr>)}</tbody>
      </table>
      {pin && <p className="baseline">Pinned {pin.title} · {pin.time.toFixed(4)} s</p>}
      <p>World coordinates · Floor Y = −10. Pin a pose to measure travel and local rotation changes.</p>
    </div>
    <div className="row">
      <Button variant="contained" fullWidth startIcon={<Download size={16}/>} disabled={!inspector} onClick={exportReport}>Pose JSON</Button>
      <Button variant="outlined" fullWidth startIcon={<Camera size={16}/>} disabled={!inspector} onClick={() => inspector && download("frame-" + Math.round(clock.time * hz) + ".png",inspector.image())}>Frame PNG</Button>
    </div>
  </section>;
}
