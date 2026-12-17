import type { PlanData } from "../services/api";
import type { MotionData } from "../engine/MotionTracks";

export interface MotionDraft {
  plan: PlanData | null;
  raw?: MotionData;
  title: string;
  // Only explicit opens from the library or profile replace the editor contents.
  openId: number;
}
