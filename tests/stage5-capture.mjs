import { capture } from "./helpers/capture-comparison.mjs";
import { existsSync } from "node:fs";
const dir = "test-results/stage5/";
const front = [-1.14, 10, 43, false, 0.1];
const wide = [-0.35, 10, 44, false, 0.08];
const cyrene = [...front];
cyrene[3] = true;
const pair = (seconds) => [
  ["before" + seconds, "natural" + seconds],
  ["Stage 4 · Manual JSON", "Stage 5 · Library"],
  front,
];
const list = {
  six: pair(6),
  four: pair(4),
  shoes: [
    ["before4", "natural4"],
    ["Stage 4 · Shoes", "Stage 5 · Shoes"],
    [0.52, 1.6, 14, true, 0.15, -0.6, 0],
  ],
  hands: [
    ["before6", "natural6"],
    ["Stage 4 · Left hand", "Stage 5 · Left hand"],
    [-1.13, 14.8, 22, true, 0.02, -0.5, 1.8],
  ],
  fabric: [["before4", "natural4"], ["Stage 4 · Cyrene", "Stage 5 · Cyrene"], cyrene],
  mirror: [
    ["natural4", "mirror"],
    ["Right turn · left hand", "Left turn · right hand"],
    [0, 10, 43, false, 0.12],
  ],
  accents: [["gentle4", "energetic4"], ["Gentle", "Energetic"], front],
  arcs: [["elegant4", "playful4"], ["Elegant", "Playful"], front],
  stops: [["energetic4", "sharp"], ["Energetic · soft", "Energetic · sharp"], front],
  overlap: [["natural6", "overlap"], ["Step then lift", "Step with lift · pause"], front],
  transition: [
    ["flow", "flow"],
    ["Walk · reach · point", "Cyrene · release"],
    [wide, [-0.25, 11, 41, true, 0.05]],
  ],
  dance: [
    ["dance", "dance"],
    ["Sweep · roll · spin", "Cyrene · settle"],
    [wide, [-0.35, 10, 44, true, 0.08]],
  ],
  pose: [
    ["pose", "pose"],
    ["Crouch · rise · transfer", "Cyrene · loaded stance"],
    [wide, [-0.35, 10, 44, true, 0.08]],
  ],
  saved: [
    ["chain", "reopened"],
    ["Generated · complete chain", "Fresh Profile replay"],
    [0.74, 10, 44, false, 0.1],
  ],
};
for (const id of ["freshA", "freshB", "live1", "live2", "live3"])
  if (existsSync(dir + "solved/" + id + ".gz"))
    list[id] = id.startsWith("live")
      ? [
          [id === "live1" ? "natural6" : "natural4", id],
          ["Scripted", "Live · " + (id === "live1" ? "first" : "revised")],
          front,
        ]
      : [
          [id, id],
          ["Independent script", "Cyrene"],
          [false, true].map(mesh => [id==="freshB" ? .86 : -.35, 10, 44, mesh, .08]),
        ];
await capture(dir, list);
