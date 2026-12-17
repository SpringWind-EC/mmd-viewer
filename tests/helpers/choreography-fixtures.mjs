// Independent scripted interpretations. No prompt parsing or provider access.
export const prompt = "Turn around gracefully, raise your right hand and wave twice.";
export const cue = (type, start, end, params = {}) => ({ type, start, end, ...params });
export const turn = (degrees, a, b) => cue("turn", a, b, { degrees });
export const arm = (side, target, a, b) => cue("arm", a, b, { side, target });
export const wave = (side, cycles, a, b) => cue("wave", a, b, { side, cycles });
export const step = (side, forward, a, b) => cue("step", a, b, { side, forward, right: 0, contact: "step" });
export const score = (duration, events, extra = {}) => ({
  duration,
  initial: "new",
  frame: "character",
  style: "natural",
  stop: "soft",
  isolation: "none",
  feet: "free",
  finish: "hold",
  events,
  ...extra,
});
const greeting = (side, yaw) =>
  score(
    4,
    [turn(yaw, 0, 1.8), arm(side, "raised", 1.2, 2.2), wave(side, 2, 2, 3.5), arm(side, "relaxed", 3.3, 4)],
    { style: "graceful", finish: "relaxed" },
  );
export const primary = greeting("right", 180);
export const chain = [
  ["Take a small step forward with your right foot and settle.", score(1.6, [step("right", 0.9, 0.3, 1.15)])],
  [
    "From that pose, turn 90 degrees to your left and raise your right hand.",
    score(2, [turn(-90, 0, 1.5), arm("right", "raised", 0.65, 1.75)], { initial: "continue" }),
  ],
  [
    "Keep facing that way, wave twice, then lower your hand and hold still.",
    score(2.8, [wave("right", 2, 0, 1.5), arm("right", "relaxed", 1.5, 2.25), cue("hold", 2.25, 2.8)], {
      initial: "continue",
      finish: "relaxed",
    }),
  ],
];
const salute = [arm("right", "raised", 0, 0.8), wave("right", 2, 0.8, 2.3), arm("right", "relaxed", 2.3, 3)];
const style = (style, stop = "soft") => score(3, salute, { style, stop, finish: "relaxed" });
export const scripts = {
  primary: [prompt, primary],
  mirror: ["Turn 180 degrees to your left and wave twice with your left hand.", greeting("left", -180)],
  sequential: [
    "Wave twice with your right hand, then turn around.",
    score(4.8, [...salute, turn(180, 3, 4.8)]),
  ],
  concurrent: [
    "Wave twice with your right hand while turning around.",
    score(4.8, [salute[0], turn(180, 0.65, 2.45), ...salute.slice(1), cue("hold", 3, 4.8)]),
  ],
  forward: [
    "Turn right 90 degrees, then take one step forward in the new direction.",
    score(3, [turn(90, 0, 1.3), step("left", 1.25, 1.65, 2.6)]),
  ],
  lean: [
    "Keep both feet planted, lean forward gently, pause for half a second and straighten up.",
    score(
      2.5,
      [cue("lean", 0, 1, { degrees: 16 }), cue("hold", 1, 1.5), cue("lean", 1.5, 2.5, { degrees: 0 })],
      { style: "gentle", feet: "planted" },
    ),
  ],
  wrist: [
    "Keep the rest of your body still and move only your right wrist three times.",
    score(2.4, [wave("right", 3, 0, 2.4)], { isolation: "wrist" }),
  ],
  both: [
    "Raise both hands, leave the left hand up and wave twice with the right.",
    score(3, [arm("both", "raised", 0, 1), wave("right", 2, 1, 2.6)]),
  ],
  lift: [
    "Shift onto your left foot, lift your right foot slightly and put it back down.",
    score(3, [
      cue("shift", 0, 0.7, { right: -0.65 }),
      cue("foot", 0.8, 1.4, { side: "right", height: 0.4 }),
      cue("foot", 1.8, 2.4, { side: "right", height: 0 }),
      cue("shift", 2.4, 3, { right: 0 }),
    ]),
  ],
  reach: [
    "Reach with your left hand while shifting your weight, then return to the starting pose.",
    score(3, [
      arm("left", "forward", 0, 1.2),
      cue("shift", 0, 1.2, { right: -0.45 }),
      arm("left", "rest", 1.5, 2.8),
      cue("shift", 1.5, 2.8, { right: 0 }),
    ]),
  ],
  long: [
    "Crouch slowly, rise, take two steps and finish with a short wave over eight seconds.",
    score(
      8,
      [
        cue("height", 0, 2, { up: -2.3 }),
        cue("height", 2, 3.5, { up: 0 }),
        step("right", 1, 3.8, 4.6),
        step("left", 1.8, 5, 5.8),
        arm("right", "raised", 5.6, 6.55),
        wave("right", 1, 6.45, 7.25),
        arm("right", "relaxed", 7.15, 8),
      ],
      { finish: "relaxed" },
    ),
  ],
  spin: ["Turn once all the way around to the right.", score(4.2, [turn(360, 0, 4)])],
  gentle: ["Wave twice gently in three seconds.", style("gentle")],
  energetic: ["Wave twice energetically in three seconds.", style("energetic")],
  sharp: ["Wave twice energetically with a sharp stop.", style("energetic", "sharp")],
  fast: [
    "Raise your left hand and wave twice quickly. Leave it up.",
    score(2, [arm("left", "raised", 0, 0.8), wave("left", 2, 0.8, 1.85)]),
  ],
  slow: [
    "Raise your left hand and wave twice slowly. Leave it up.",
    score(4, [arm("left", "raised", 0, 1.25), wave("left", 2, 1.25, 3.9)]),
  ],
  pivot: [
    "Pivot the left foot 20 degrees on its heel.",
    score(1.5, [cue("pivot", 0, 1, { side: "left", anchor: "heel", degrees: 20 })]),
  ],
  slide: [
    "Slide your right foot forward.",
    score(1.5, [{ ...step("right", 1, 0.2, 1.2), contact: "slide" }]),
  ],
};
export const invalid = {
  fixed: score(2, [step("right", 0.8, 0, 1), step("left", 1.2, 1, 2)], { feet: "planted" }),
  target: score(2, [arm("left", "door", 0, 1)]),
  conflict: score(2, [arm("left", "raised", 0, 1), arm("left", "rest", 0.6, 2)]),
  time: score(1, [turn(90, 0, 1.2)]),
  count: score(2, [wave("right", 2.5, 0, 2)]),
  limit: score(31, [turn(90, 0, 1)]),
  frame: { ...primary, frame: "screen" },
  predecessor: chain[1][1],
  blockedCut: score(7, [turn(180, 0, 4), arm("left", "raised", 3, 6)]),
};
