# Stage 5 — Build a reusable movement library

Continue the MMD Viewer motion optimization project in `F:\mmd-viewer`. I approved Stage 4 on December 16, 2026. I authorize Stage 5 now. Work through implementation, testing, visual inspection and refinement. Stop at my review gate.

## Goal

Make unfamiliar requests produce natural, connected whole-body movements. Build reusable, parameterized movement patterns that the existing choreography planner can select and combine. Pay special attention to how one movement prepares for the next, how weight transfers and how style affects visible motion.

## Starting point

- Read `AGENTS.md` and `MOTION_ROADMAP.md`, especially Current checkpoint, Decisions and inputs, Stage 4 results, Stage 5 and Evaluation for every stage. Inspect Git status and relevant diffs. Preserve unrelated changes, existing saved data, all original references and evidence from Stages 1–4. Put new evidence under `test-results/stage5/`. Keep maintained tests and helpers in normal project test directories.
- Trace the real path from `public/MotionPlanPrompt.txt`, `server/src/choreography.ts`, `plan-schema.ts`, `generation.ts` and `app.ts` through the client, PlanChain, compilers, body and leg mechanics, rig calibration, playback, Profile and VMD export. Reuse existing capabilities and keep the design as small as practical.
- Preserve independent channels, deliberate holds, smooth joins, signed rotation, fitted paths, contact controls, constrained IK, deliberate isolation, Manual JSON, legacy programs, raw VMD and complete saved continuations. Existing saved plans should retain their movement when the library changes.
- Verify the starting baseline. Stage 4 recorded 99 motion tests, 16 server tests, a passing type check and build with a Vite chunk warning. Review the actual Stage 4 footage and measurements. Known issues include brisk turning footwork, residual arm spread and limited distinction between sharp and soft stops.

## First experiment and minimum acceptance

Use this request at two tempos, first over six seconds, then over four seconds.

“Turn 90 degrees to your right, take one step forward with your right foot in the new direction, then raise your left hand and wave twice. Lower your hand and settle.”

1. Before editing, establish a hand-written Manual JSON target and capture the current Stage 4 behavior at both tempos. Record the exact inputs, schedule, camera, rig and sampling times. Preserve genuine failures when a route cannot express the request.
2. Compose the same sequence using independent reusable entries. Preserve the signed turn, character-relative forward direction, anatomical sides, order, two complete cycles and relaxed finish. Keep the same user constraints and comparable timing across versions. No custom routine for this sentence.
3. Check actual solved movement after PMX grants and IK. Verify the right foot lands in the new direction, support changes in time, the left hand clearly rises, four alternating extrema form two full waves, and both feet settle without drift. Inspect pose and velocity immediately before and after every join against the Stage 1 continuity tests. Preserve intentional pauses and carry through velocity where the motion should flow.
4. Mirror the sequence, vary the starting pose and support foot, overlap a gesture with a step, and change style without losing the timing or count. Include a pause and a continuation from an already saved sequence. Reserve unfamiliar combinations for independent validation after tuning.

## Library and application integration

- Begin with walks, individual steps, turns, weight shifts, leans, rises, crouches, waves, reaches and pointing. Then add dance sweeps, rolls, spins and transitions. Define each movement precisely, document supported variants and report any remaining gaps.
- Give entries explicit entry and exit pose, velocity, support foot, contact phases, duration, amplitude, side, direction, affected channels and permissible overlaps. Derive distances and targets from rig measurements where possible. Explain units, defaults and safe ranges. Keep common behavior shared.
- Implement preparation, weight transfer, follow-through and recovery across adjacent patterns. Preserve stationary contacts and explicit isolation. Reject incompatible constraints with an actionable explanation. Avoid hidden resets, unwanted stops, limb stretching and silently changing requested counts or times.
- Make elegant, energetic, gentle and playful variants visibly distinct using timing, arcs, posture and coordination. Keep requested duration and repetition counts fixed when comparing styles.
- Integrate through the real Generate Motion Plan workflow. Keep AI output focused on intent and resolve it deterministically through the library. Update prompt, schema, validation and client together where needed. Bound expansion, respect existing API limits and retain the last playable draft on failure. Verify preview, saving, fresh reopening, further continuation, random seeking and VMD reimport.
- Use the original Qieqie references for observation and comparison. Avoid embedding reference trajectories, hard-coded benchmark solutions or a phrase dictionary. When coverage is broad enough, evaluate whether motion matching improves the same benchmarks. Document the evidence and any coverage gaps. Defer model training until there is a diverse dataset and a defined independent evaluation split.

## Verification and handoff

- Start with Manual JSON, then injected high-level responses through the actual endpoint and viewer. Keep routine tests local and key-free. Follow AGENTS.md for a small number of focused live checks only after local validation. Cache sanitized results. Separate language interpretation from deterministic execution and report failures honestly.
- Use Node.js 22 or later. Run `npm.cmd run test:motion`, `npm.cmd run test:server`, `npm.cmd run check:server` and `npm.cmd run build`. Exercise the viewer in a browser using isolated storage. Reuse the Stage 4 QA helpers and check previous controls for regressions.
- Sample solved poses and skinned shoes at 120 Hz where needed. Report timing, winding, repetition count, contact errors, sliding, penetration, IK error, speed, acceleration, jerk, unintended stops and join discontinuities. Include means and worst times or frames. Treat estimated balance separately from measured contact geometry. Compare with a second genuinely different calibrated rig before claiming portability. If unavailable, report that limitation and complete the other checks.
- Create `test-results/stage5/review.html` and synchronized 30 fps MP4s showing Stage 4 versus Stage 5 at both tempos, mirrored and unfamiliar combinations, style differences, transitions, saved replay and representative live output if available. Match camera, model placement, lighting and clock. Use the mannequin for body motion and Cyrene for fingers, clothing and feet. Include labels, timestamps, frame stepping, event jumps, speed controls and warnings. Inspect at normal and half speed, refine visible defects, then verify every clip plays through and stays synchronized.
- Update the roadmap checkpoint in place with changed files, actual results, links, limitations and one next action. Preserve my Stage 4 approval. Do not create separate progress logs.
- In the final reply, summarize what improved, how to try it, supported movements, before/after results, test status and remaining limitations. Include playable comparisons and the interactive review link. Separate automated checks, your visual assessment and my personal approval. Stop for my review.
