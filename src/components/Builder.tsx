import { Button, MenuItem, Select, Slider } from "@mui/material";
import { starters, type Starter } from "../starters";
import type { Intensity } from "../engine/RigCalibration";
import type { PlanData } from "../services/api";

interface Settings { clip: Starter; seconds: number; intensity: Intensity }

export function settingsFor(plan: PlanData | null): Settings {
  const action = plan && "actions" in plan && plan.actions.length === 1 ? plan.actions[0] : null;
  const match = starters.find(item => item.type === action?.type);
  return {
    clip: match ?? starters[0],
    seconds: match && plan && "duration" in plan ? plan.duration : starters[0].plan.duration,
    intensity: match && action?.intensity || "medium",
  };
}

export default function Builder({ settings, change }: { settings: Settings; change: (settings: Settings) => void }) {
  const { clip, seconds, intensity } = settings;
  return <div className="builder">
    <label className="editor-label" id="action-label">Motion</label>
    <Select labelId="action-label" fullWidth value={clip.type} onChange={event => {
      const next = starters.find(item => item.type === event.target.value);
      if (next) change(settingsFor(next.plan));
    }}>
      {starters.map(item => <MenuItem key={item.type} value={item.type}>
        <span className="action-option row">
          <img style={{backgroundColor:item.color + "55"}} src={"/previews/"+item.type+".webp"} alt=""/>{item.name}
        </span>
      </MenuItem>)}
    </Select>
    <div className="row between editor-label"><span>Duration</span><output>{seconds.toFixed(1)} s</output></div>
    <Slider aria-label="Duration in seconds" value={seconds} min={0.5} max={5} step={.1}
      onChange={(_,value) => change({...settings,seconds:Number(value)})}/>
    {clip.type !== "bow" && <>
      <div className="editor-label">Intensity</div>
      <div className="intensity row" role="group" aria-label="Intensity">
        {(["mild","medium","strong"] as const).map(level => <Button key={level} aria-pressed={level === intensity}
          onClick={() => change({...settings,intensity:level})}>{level[0].toUpperCase() + level.slice(1)}</Button>)}
      </div>
    </>}
    <p className="hint">Runs locally. Switch to Manual JSON after applying to fine-tune the plan.</p>
  </div>;
}
