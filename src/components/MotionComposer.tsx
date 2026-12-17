import { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Button, CircularProgress, IconButton, TextField, Tooltip } from "@mui/material";
import { ArrowRight, Blocks, Braces, ChevronRight, PanelRightClose, Play, SlidersHorizontal, Sparkles } from "lucide-react";
import { generateMotion } from "../services/generateMotion";
import { generatePlan, type PlanData } from "../services/api";
import { planContext, segmentsOf } from "../engine/PlanChain";
import { isRawVmdJson, rawVmdJsonToMotion } from "../engine/RawVmdMotion";
import type { MotionData } from "../engine/MotionTracks";
import { StarterCard } from "../pages/LibraryPage";
import { starters, type Starter } from "../starters";
import Builder, { settingsFor } from "./Builder";
import JsonEditor, { shortcut } from "./JsonEditor";
import "./motionPanel.css";

interface Props {
  onMotionGenerated: (motion: MotionData, title: string) => void;
  onPlanGenerated: (plan: PlanData, title: string, schedule?: string) => void;
  schedule?: string;
  playbackError: string | null;
  clearError: () => void;
  current: PlanData | null;
  collapse: () => void;
}

export default function MotionComposer({ onMotionGenerated, onPlanGenerated, playbackError, clearError, current, schedule, collapse }: Props) {
  const [mode, setMode] = useState<"builder" | "manual" | "ai">(
    !import.meta.env.DEV && starters.some(clip => clip.plan === current) ? "builder" : "manual"
  );
  const [settings, setSettings] = useState(() => settingsFor(current));
  const manual = mode === "manual";
  const ai = mode === "ai";
  const [prompt, setPrompt] = useState("");
  const [json, setJson] = useState(() => current ? JSON.stringify(current, null, 2) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const segments = segmentsOf(current);

  function resetMessage() { setError(""); clearError(); }
  function edit(value: string) { resetMessage(); setJson(value); }

  async function run(task: () => void | Promise<void>) {
    if (busy) return;
    resetMessage();
    setBusy(true);
    try { await task(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load this motion."); }
    finally { setBusy(false); }
  }

  function generate(raw = false) {
    if (!prompt.trim()) return;
    void run(async () => {
      if (raw) return onMotionGenerated(await generateMotion(prompt), "Generated keyframes");
      const { plan, intent } = await generatePlan(prompt, planContext(current));
      const events = intent.events.map(e => [
        e.start + "–" + e.end, "side" in e ? e.side : "", e.type,
        "stride" in e ? "×" + e.steps + " · " + e.stride + " units" : "direction" in e ? e.direction :
        "target" in e ? e.target : "degrees" in e ? e.degrees + "°" : "cycles" in e ? "×" + e.cycles : "",
      ].filter(Boolean).join(" "));
      onPlanGenerated(plan, prompt.trim().slice(0, 120),
        [intent.style, intent.initial, intent.duration + " s", ...events].join(" · "));
    });
  }

  function apply(text: string, filename?: string) {
    if (!text.trim()) throw Error("Paste motion JSON or choose a starter below.");
    const parsed = JSON.parse(text);
    if (isRawVmdJson(parsed)) {
      onMotionGenerated(rawVmdJsonToMotion(parsed), filename || "VMD keyframes");
    } else if (parsed && (Array.isArray(parsed.actions) || Array.isArray(parsed.operators) || Array.isArray(parsed.segments))) {
      const match = starters.find(clip => JSON.stringify(clip.plan) === JSON.stringify(parsed));
      onPlanGenerated(parsed, filename || match?.name || (parsed.segments ? "Manual sequence" : "Manual plan"));
    } else if (Array.isArray(parsed?.keyframes)) {
      onMotionGenerated(parsed, filename || "Manual keyframes");
    } else throw Error("Expected a motion plan, sequence, keyframes or converted VMD JSON.");
  }

  function build() {
    const { clip, seconds, intensity } = settings;
    const plan = { duration: seconds, actions: [{ type: clip.type, ...(clip.type !== "bow" && { intensity }) }] };
    void run(() => {
      onPlanGenerated(plan, clip.name);
      setJson(JSON.stringify(plan, null, 2));
    });
  }

  function open(clip: Starter) {
    resetMessage();
    if (ai) { setPrompt(clip.prompt); return; }
    void run(() => {
      setSettings(settingsFor(clip.plan));
      onPlanGenerated(clip.plan, clip.name);
      setJson(JSON.stringify(clip.plan, null, 2));
    });
  }

  return <section className="motion-panel" aria-label="Motion controls">
    <div className="row between composer-head">
      <h1 className="row"><SlidersHorizontal size={20}/>Motion composer</h1>
      <Tooltip title="Hide controls"><IconButton className="controls-toggle" onClick={collapse} aria-label="Hide controls"><PanelRightClose size={18}/></IconButton></Tooltip>
    </div>
    <div className="mode-switch row" role="group" aria-label="Motion input mode">
      <Button disabled={busy} onClick={() => {resetMessage();setMode("builder");}} aria-pressed={mode === "builder"} startIcon={<Blocks size={16}/>}>Builder</Button>
      <Button disabled={busy} onClick={() => {resetMessage();setMode("ai");}} aria-pressed={ai} startIcon={<Sparkles size={16}/>}>AI</Button>
      <Button disabled={busy} onClick={() => {resetMessage();setMode("manual");}} aria-pressed={manual} startIcon={<Braces size={16}/>}>Manual JSON</Button>
    </div>
    <div className="compose-area">
      {mode === "builder" ? <Builder settings={settings} change={setSettings}/> : manual ? <JsonEditor value={json} change={edit} report={setError} disabled={busy}
        restore={current ? () => edit(JSON.stringify(current, null, 2)) : undefined}
        submit={() => void run(() => apply(json))}
        load={file => void run(async () => {
          const text = await file.text();
          apply(text, file.name.slice(0,120));
          // Large performances can contain tens of MB of dense frames.
          setJson(text.length <= 150000 ? text : "");
        })}/> :
        <>
          <label className="editor-label" htmlFor="motion-prompt">Describe a motion</label>
          <TextField id="motion-prompt" multiline rows={5} value={prompt} onChange={e => {resetMessage();setPrompt(e.target.value);}}
            onKeyDown={e => shortcut(e, () => generate())} placeholder="Raise your left hand, wave twice, then lower it slowly over four seconds."/>
          <p className="hint">Include a side and duration. Say “from that pose” to continue a held plan.</p>
          <p className="hint">AI requires an account and uses OpenAI credits.</p>
        </>}
      {(error || playbackError) && <Alert className="motion-panel-error" severity={error ? "error" : "warning"} onClose={resetMessage}>{error || playbackError}</Alert>}
      <Button variant="contained" fullWidth className="apply-motion" onClick={() => manual ? void run(() => apply(json)) : ai ? generate() : build()}
        disabled={busy || (manual && !json.trim()) || (ai && !prompt.trim())}
        startIcon={busy ? <CircularProgress color="inherit" size={16}/> : !ai ? <Play fill="currentColor" size={16}/> : <Sparkles size={17}/>}>
        {busy ? manual ? "Loading…" : "Generating..." : manual ? "Apply JSON Motion" : ai ? "Generate Motion Plan" : "Apply motion"}
      </Button>
      {ai && <Button variant="outlined" fullWidth onClick={() => generate(true)} disabled={busy || !prompt.trim()}>Generate Raw Motion</Button>}
      {current && segments.length > 0 && <div className="hint" role="status">
        Current plan · {segments.length} {segments.length === 1 ? "segment" : "segments"} · {segments.reduce((t,p) => t + p.duration,0).toFixed(2)} s
        {schedule && <details><summary>Last choreography</summary>{schedule}</details>}
      </div>}
    </div>
    <div className="quick-start">
      <div className="row between">
        <h2>{!ai ? "Quick start" : "Prompt ideas"}</h2>
        <Link className="row" to="/library">View all <ArrowRight size={14}/></Link>
      </div>
      {!ai ? <div className="picks" inert={busy}>{starters.slice(0,3).map(clip => <StarterCard key={clip.type} clip={clip} onOpen={open}/>)}</div> :
        starters.slice(0,3).map(clip => <Button fullWidth key={clip.type} disabled={busy} onClick={() => open(clip)} endIcon={<ChevronRight size={16}/>}>{clip.name}</Button>)}
    </div>
  </section>;
}
