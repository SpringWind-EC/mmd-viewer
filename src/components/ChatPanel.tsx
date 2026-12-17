import { useRef, useState } from "react";
import { isRawVmdJson, rawVmdJsonToMotion } from "../engine/RawVmdMotion";
import { generateMotion } from "../services/generateMotion";
import { generatePlan, type PlanData } from "../services/api";
import { planContext, segmentsOf } from "../engine/PlanChain";
import "./motionPanel.css";

interface Props {
  onMotionGenerated: (motion: any) => void;
  onPlanGenerated: (plan: PlanData, title:string, schedule?:string) => void;
  schedule?: string;
  playbackError: string | null;
  current: PlanData | null;
}

type Mode = "ai" | "manual";

export default function ChatPanel({
  onMotionGenerated,
  onPlanGenerated,
  playbackError,
  current,
  schedule,
}: Props) {

  const [mode, setMode] = useState<Mode>(import.meta.env.DEV ? "manual" : "ai");

  const [prompt, setPrompt] = useState("");
  const [jsonInput, setJsonInput] = useState("");
  const motionFile = useRef<HTMLInputElement>(null);

  const segments = segmentsOf(current);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // =========================
  // AI GENERATION MODE
  // =========================
  async function handleGenerate() {
    setLoading(true);
    setError(null);

    try {
      const motion = await generateMotion(prompt);

      onMotionGenerated(motion);

    } catch (err: any) {
      console.error(err);
      setError((err as Error).message || "AI generation failed");
    }

    setLoading(false);
  }

  async function handleGenerateMotionPlan() {
    setLoading(true);
    setError(null);

    try {
      const { plan,intent } = await generatePlan(prompt,planContext(current));
      onPlanGenerated(plan,prompt.trim().slice(0,120),intent.style + " · " + intent.initial + " · " + intent.duration + " s · " +
        intent.events.map(e => [e.start+"–"+e.end, "side" in e ? e.side : "", e.type,
          "stride" in e ? "×"+e.steps+" · "+e.stride+" units" : "direction" in e ? e.direction : "target" in e ? e.target : "degrees" in e ? e.degrees+"°" : "cycles" in e ? "×"+e.cycles : ""
        ].filter(Boolean).join(" ")).join(" · "));
    } catch (err: any) {
      console.error(err);
      setError((err as Error).message || "Motion plan generation failed");
    }

    setLoading(false);
  }

  // =========================
  // MANUAL JSON MODE
  // =========================
  function handleManualSubmit(text: string) {
    setError(null);

    try {
      const parsed = JSON.parse(text);

      if (isRawVmdJson(parsed)) {
        const motion = rawVmdJsonToMotion(parsed);


        onMotionGenerated(motion);
        return;
      }

      if (Array.isArray(parsed?.segments)) {
        if (parsed.segments.length < 2 || parsed.segments.some((segment: unknown) =>
          !segment || typeof segment !== "object" ||
          !Array.isArray((segment as { operators?: unknown }).operators) ||
          !(segment as { operators: unknown[] }).operators.length)) {
          setError("A motion sequence needs at least two segments with operators.");
          return;
        }
        onPlanGenerated(parsed,"Manual sequence");
        return;
      }

      if (!parsed.duration || typeof parsed.duration !== "number") {
        setError("Invalid motion JSON: missing duration");
        return;
      }

      if (Array.isArray(parsed.actions) || Array.isArray(parsed.operators)) {
        if (
          (!Array.isArray(parsed.actions) || parsed.actions.length < 1) &&
          (!Array.isArray(parsed.operators) || parsed.operators.length < 1)
        ) {
          setError("Invalid motion plan JSON: missing actions or operators");
          return;
        }


        onPlanGenerated(parsed,"Manual plan");
        return;
      }

      if (!Array.isArray(parsed.keyframes)) {
        setError("Invalid JSON: expected keyframes, actions, or operators");
        return;
      }

      if (parsed.keyframes.length < 2) {
        setError("Invalid motion JSON: needs at least 2 keyframes");
        return;
      }
      
      onMotionGenerated(parsed);

    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Invalid JSON format");
    }
  }

  return (
    <section className="motion-panel" aria-label="Motion controls">
      <header className="motion-panel-header">
        <span className="motion-panel-mark" aria-hidden="true" />
        <h1>Motion Studio</h1>
      </header>

      <div className="motion-mode-switch" role="group" aria-label="Motion input mode">
        <button
          type="button"
          onClick={() => setMode("ai")}
          className={mode === "ai" ? "is-active" : ""}
          aria-pressed={mode === "ai"}
        >
          AI
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={() => setMode("manual")}
          className={mode === "manual" ? "is-active" : ""}
          aria-pressed={mode === "manual"}
        >
          Manual JSON
        </button>
      </div>

      {(error || playbackError) && (
        <div className="motion-panel-error" role="alert">
          {error || playbackError}
        </div>
      )}

      {current && segments.length > 0 && <small role="status">
        Current plan · {segments.length} {segments.length===1 ? "segment" : "segments"} · {segments.reduce((t,p)=>t+p.duration,0).toFixed(2)} s
        {schedule && <details><summary>Last choreography</summary>{schedule}</details>}
      </small>}

      {mode === "ai" && (
        <div className="motion-panel-form">
          <label htmlFor="motion-prompt">Describe a motion</label>
          <textarea
            id="motion-prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="A slow wave, then a small bow..."
            rows={4}
          />
          <small>Say “from that pose” to continue a held plan. Use a new request to start over.</small>
          <small>Each generation uses OpenAI API credits. Manual JSON runs locally.</small>
          <button
            type="button"
            onClick={handleGenerateMotionPlan}
            disabled={loading || !prompt.trim()}
            className="motion-action motion-action-primary"
          >
            {loading ? "Generating..." : "Generate Motion Plan"}
          </button>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={loading || !prompt.trim()}
            className="motion-action motion-action-secondary"
          >
            Generate Raw Motion
          </button>
        </div>
      )}

      {mode === "manual" && (
        <div className="motion-panel-form">
          <div className="motion-json-heading">
            <label htmlFor="motion-json">Motion JSON</label>
            <button type="button" disabled={loading} onClick={() => motionFile.current?.click()}>
              {loading ? "Loading…" : "Load JSON file"}
            </button>
            <input ref={motionFile} type="file" hidden accept=".json,application/json"
              aria-label="Motion JSON file" onChange={async event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (!file) return;
                setLoading(true);
                try {
                  // Long performances can take tens of MB. Avoid laying
                  // out the entire file in the editable text area.
                  handleManualSubmit(await file.text());
                } catch {
                  setError("Could not read the selected motion file.");
                } finally {
                  setLoading(false);
                }
              }} />
          </div>
          <textarea
            id="motion-json"
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            placeholder="Paste motion JSON here"
            rows={8}
            className="motion-json-input"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => handleManualSubmit(jsonInput)}
            className="motion-action motion-action-secondary"
          >
            Apply JSON Motion
          </button>
        </div>
      )}


    </section>
  );
}
