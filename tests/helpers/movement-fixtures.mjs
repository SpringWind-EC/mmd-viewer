import { score, cue, turn, step, arm, wave, chain } from "./choreography-fixtures.mjs";
export { chain };
export const prompt =
  "Turn 90 degrees to your right, take one step forward with your right foot in the new direction, then raise your left hand and wave twice. Lower your hand and settle.";
export const benchmark = (d, style = "natural", mirror = false) => {
  const [a, b, c, e] = [0.25, 0.45, 0.6, 0.85].map((t) => +(t * d).toFixed(3));
  const hand = mirror ? "right" : "left";
  return score(
    d,
    [
      turn(mirror ? -90 : 90, 0, a),
      step(mirror ? "left" : "right", 1.3, a, b),
      arm(hand, "raised", b, c),
      wave(hand, 2, c, e),
      arm(hand, "relaxed", e, d),
    ],
    { style, finish: "relaxed" },
  );
};
const settle = (a, b) => cue("transition", a, b);
const relaxed = { finish: "relaxed" };
export const scripts = {
  natural6: [prompt + " Take six seconds.", benchmark(6)],
  natural4: [prompt + " Take four seconds.", benchmark(4)],
  mirror: [
    "Turn left 90°, step forward on the left and wave twice on the right. Lower and settle.",
    benchmark(4, "natural", true),
  ],
  ...Object.fromEntries(
    ["gentle", "energetic", "elegant", "playful"].map((s) => [
      s + "4",
      [prompt + " Four seconds, " + s + ".", benchmark(4, s)],
    ]),
  ),
  sharp: [
    prompt + " Four seconds, energetic with a sharp stop.",
    { ...benchmark(4, "energetic"), stop: "sharp" },
  ],
  overlap: [
    "Start lifting while stepping, hold for 0.6 s, then wave twice and lower.",
    score(
      6,
      [
        turn(90, 0, 1.5),
        step("right", 1.3, 1.5, 2.7),
        arm("left", "raised", 2.1, 3),
        cue("hold", 3, 3.6),
        wave("left", 2, 3.6, 5.1),
        arm("left", "relaxed", 5.1, 6),
      ],
      relaxed,
    ),
  ],
  flow: [
    "Walk three steps starting left, reach forward with the right hand, point outward with the left and settle.",
    score(
      5,
      [
        cue("walk", 0, 2.4, { side: "left", steps: 3, stride: 0.6 }),
        cue("reach", 1.45, 2.6, { side: "right", direction: "forward" }),
        cue("point", 2.55, 3.6, { side: "left", direction: "outward" }),
        settle(4, 5),
      ],
      relaxed,
    ),
  ],
  dance: [
    "Sweep both arms outward, roll the torso right, spin left once and settle.",
    score(
      7,
      [
        cue("sweep", 0, 1.65, { side: "both", direction: "outward" }),
        cue("roll", 0.9, 2.25, { side: "right", cycles: 1 }),
        cue("spin", 2.25, 6, { side: "left" }),
        settle(6, 7),
      ],
      { ...relaxed, style: "elegant" },
    ),
  ],
  pose: [
    "Crouch into a forward lean, rise, shift left, step right and recover.",
    score(
      5,
      [
        cue("crouch", 0, 0.9, { depth: 1.8 }),
        cue("lean", 0.2, 0.8, { degrees: 10 }),
        cue("rise", 0.9, 1.8),
        cue("lean", 1, 1.7, { degrees: 0 }),
        cue("shift", 1.8, 2.6, { right: -0.6 }),
        step("right", 1, 2.6, 3.7),
        settle(3.9, 5),
      ],
      relaxed,
    ),
  ],
};
