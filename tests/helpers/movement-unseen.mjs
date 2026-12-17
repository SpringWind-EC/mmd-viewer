// Separate validation combinations. Keep these out of style and gait tuning.
import { score, cue, turn, arm, step, wave } from "./choreography-fixtures.mjs";
export const unseen = {
  freshA: [
    "Walk backwards for two steps starting on the right, point forward with the left, pause, roll left and settle.",
    score(
      5,
      [
        cue("walk", 0, 1.6, { side: "right", steps: 2, stride: -0.75 }),
        cue("point", 0.8, 1.6, { side: "left", direction: "forward" }),
        cue("hold", 1.6, 2),
        cue("roll", 2, 3.6, { side: "left", cycles: 1, amplitude: 0.7 }),
        cue("transition", 3.8, 5),
      ],
      { style: "playful", finish: "relaxed" },
    ),
  ],
  freshB: [
    "Lean back, turn left 60°, step diagonally with the right foot as both hands rise, wave three times, then relax.",
    score(
      6,
      [
        cue("lean", 0, 0.5, { degrees: -8 }),
        turn(-60, 0.5, 1.5),
        cue("lean", 0.5, 1.3, { degrees: 0 }),
        { ...step("right", 0.85, 1.5, 2.5), right: 0.48 },
        arm("both", "raised", 1.8, 2.6),
        wave("both", 3, 2.6, 4.9),
        cue("transition", 4.9, 6),
      ],
      { style: "elegant", finish: "relaxed" },
    ),
  ],
};
