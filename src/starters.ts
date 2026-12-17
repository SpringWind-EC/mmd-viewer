import type { Intensity } from "./engine/RigCalibration";
import type { PlanData } from "./services/api";
import { bow, peace, wave } from "./starters/gestures";
import { crouch, run, sway } from "./starters/movement";
import { jab, stance, uppercut } from "./starters/combat";

export const categories = ["Gestures", "Movement", "Combat"] as const;

// Keep stable search and artwork IDs, independent of the legacy action dispatcher.
const programs = {
  wave_right: wave, run_forward: run, left_jab: jab,
  bow, dance_sway: sway, fighting_stance: stance,
  crouch, photo_peace_sign: peace, right_uppercut: uppercut,
};

function starter(type: keyof typeof programs, name: string, category: typeof categories[number],
  duration: number, color: string, prompt: string, pose: number) {
  const plan = programs[type](duration, "medium");
  return { type, name, category, color, prompt, plan, pose };
}

export const starters = [
  starter("wave_right", "Friendly wave", "Gestures", 3, "#8573dd", "Raise your right hand, wave twice and lower it over three seconds.", 0.445),
  starter("run_forward", "Run forward", "Movement", 2, "#479eaa", "Run forward for two seconds, swinging both arms naturally.", 0.425),
  starter("left_jab", "Quick jab", "Combat", 1.5, "#cc8069", "Throw a quick left jab and return to guard in one and a half seconds.", 0.49),
  starter("bow", "Gentle bow", "Gestures", 3, "#ba72a7", "Bow forward gently, pause, then straighten up over three seconds.", 0.5),
  starter("dance_sway", "Dance sway", "Movement", 4, "#5c89d9", "Sway from right to left over four seconds.", 0.625),
  starter("fighting_stance", "Fight stance", "Combat", 2, "#8b72c6", "Settle into a fighting stance and hold your guard up for two seconds.", 0.9),
  starter("crouch", "Low crouch", "Movement", 2.5, "#60908b", "Bend both knees and lower into a crouch over two and a half seconds.", 0.76),
  starter("photo_peace_sign", "Peace sign", "Gestures", 2, "#ac7189", "Bring your right hand beside your face in a peace sign and hold for two seconds.", 0.8),
  starter("right_uppercut", "Uppercut", "Combat", 1.5, "#ad8557", "Throw a right uppercut and recover over one and a half seconds.", 0.66),
];

export type Starter = typeof starters[number];
export const initialClip = starters[0];

export interface StarterSettings { clip: Starter; seconds: number; intensity: Intensity }

export function buildStarter({ clip, seconds, intensity }: StarterSettings) {
  return programs[clip.type](seconds, intensity);
}

// Save and Manual JSON can change key order. Only restore Builder settings
// for an exact program, so custom edits never get mistaken for a preset.
function signature(plan: PlanData) {
  return JSON.stringify(plan, (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value);
}

export function matchStarter(plan: PlanData | null): StarterSettings | undefined {
  if (!plan || "segments" in plan) return;
  const seconds = plan.duration;
  if ("actions" in plan) {
    const action = plan.actions.length === 1 && plan.actions[0];
    const clip = action && starters.find(item => item.type === action.type);
    if (clip && action) return { clip, seconds, intensity: action.intensity ?? "medium" };
    return;
  }
  const direct = starters.find(clip => clip.plan === plan);
  if (direct) return { clip: direct, seconds, intensity: "medium" };
  if (plan.poseSpace !== "absolute" || !plan.holdFinalPose || !Number.isFinite(seconds)) return;
  const key = signature(plan);
  for (const clip of starters) {
    for (const intensity of ["medium", "mild", "strong"] as const) {
      const settings = { clip, seconds, intensity };
      const candidate = buildStarter(settings);
      if (candidate.operators.length === plan.operators.length && signature(candidate) === key) return settings;
    }
  }
}
