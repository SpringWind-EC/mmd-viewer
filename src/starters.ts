import type { MotionActionType, MotionPlan } from "./engine/MotionPlan";

export const categories = ["Gestures", "Movement", "Combat"] as const;

function starter(type: MotionActionType, name: string, category: typeof categories[number],
  duration: number, color: string, prompt: string, pose: number) {
  const plan: MotionPlan = { duration, actions: [{ type }] };
  return { type, name, category, color, prompt, plan, pose };
}

export const starters = [
  starter("wave_right", "Friendly wave", "Gestures", 3, "#8573dd", "Raise your right hand, wave twice and lower it over three seconds.", 0.4),
  starter("run_forward", "Run forward", "Movement", 2, "#479eaa", "Run forward for two seconds, swinging both arms naturally.", 0.5),
  starter("left_jab", "Quick jab", "Combat", 1.5, "#cc8069", "Throw a quick left jab and return to guard in one and a half seconds.", 0.48),
  starter("bow", "Gentle bow", "Gestures", 3, "#ba72a7", "Bow forward gently, pause, then straighten up over three seconds.", 0.5),
  starter("dance_sway", "Dance sway", "Movement", 4, "#5c89d9", "Sway from right to left over four seconds.", 0.25),
  starter("fighting_stance", "Fight stance", "Combat", 2, "#8b72c6", "Settle into a fighting stance and hold your guard up for two seconds.", 0.9),
  starter("crouch", "Low crouch", "Movement", 2.5, "#60908b", "Bend both knees and lower into a crouch over two and a half seconds.", 0.85),
  starter("photo_peace_sign", "Peace sign", "Gestures", 2, "#ac7189", "Bring your right hand beside your face in a peace sign and hold for two seconds.", 0.8),
  starter("right_uppercut", "Uppercut", "Combat", 1.5, "#ad8557", "Throw a right uppercut and recover over one and a half seconds.", 0.55),
];

export type Starter = typeof starters[number];
export const initialClip = starters[0];
