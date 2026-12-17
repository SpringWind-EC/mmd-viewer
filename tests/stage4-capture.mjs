import { capture } from "./helpers/capture-comparison.mjs";
const rear = [Math.PI - 0.24, 10, 43, false, 0.1];
const close = [Math.PI, 15, 21, true, 0.03, 2, 0];
const detail = [Math.PI - 0.24, 10, 45, true, 0.1];
const front = [-0.4, 10, 45, false, 0.1];
const list = {
  primary: [
    ["before", "manual", "primary"],
    ["Stage 3 · manual (frozen)", "Stage 4 · same Manual JSON", "Stage 4 · scripted"],
    rear,
  ],
  mirror: [
    ["primary", "mirror"],
    ["Right · +180°", "Left · −180°"],
    [Math.PI, 10, 43, false, 0.06],
  ],
  order: [["sequential", "concurrent"], ["Wave, then turn", "Wave while turning"], rear],
  chain: [
    ["chain", "reopened"],
    ["Generated · three messages", "Profile · fresh viewer"],
    [1.02, 10, 44, false, 0.12],
  ],
  live: [["primary", "live3"], ["Scripted · benchmark", "Live · revised prompt"], rear],
  hands: [["primary", "live3"], ["Cyrene · scripted", "Cyrene · live"], close],
  shoes: [
    ["primary", "live3"],
    ["Cyrene · scripted", "Cyrene · live"],
    [0.33, 1.55, 13, true, 0.08],
  ],
  fabric: [["manual", "primary"], ["Cyrene · Manual JSON", "Cyrene · scripted"], detail],
  long: [
    ["long", "long"],
    ["Eight seconds · full body", "Eight seconds · feet"],
    [front, [0.33, 2.2, 16, true, 0.1, 0, 0.7]],
  ],
  first: [["live1", "live3"], ["Live · first pass (holds at 3 s)", "Live · revised (4 s)"], rear],
  left: [
    ["live4", "live4"],
    ["Live · mirrored", "Cyrene · mirrored"],
    [rear, detail],
  ],
};
await capture("test-results/stage4/", list);
