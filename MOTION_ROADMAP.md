# Motion Studio roadmap and chat handoff

Make a requested gesture recognizable, keep it moving smoothly through intermediate poses, and preserve the result when it is saved or exported. Read the checkpoint first. The stage descriptions are proposed work until their acceptance checks are complete.

## Current checkpoint

| Field | State |
| --- | --- |
| Updated | 2026-12-17 |
| Active task | All nine Studio Library starters reauthored and ready for user review. [Stage 5](#stage-5-library-and-results) approval on 2026-12-16 applies to the earlier work. No deployment. |
| Library | `src/starters.ts`, `src/starters/{score,gestures,movement,combat}.ts`, `src/components/{Builder,MotionComposer}.tsx`, `public/previews/` and [README](README.md#library-movements). Library and Builder now emit 9–45 timed operators per default. Saved legacy actions retain their original playback. |
| Run | `src/engine/{MotionProgram,BodyMechanics}.ts` and `server/src/plan-schema.ts` opt authored travel into calibrated leg IK with `mechanics.solveTravel`. The default run advances 9 units from −6 to +3 over four strides and closes the trailing foot. The prior loop stayed in place. |
| Automated | `npm.cmd run test:motion` 121/121, `npm.cmd run test:server` 18/18, `npm.cmd run check:server` and `npm.cmd run build` passed. `tests/{body-mechanics,starter-*}.test.mjs` cover 1,242 Builder combinations, solved poses, support, seeking and 30 fps VMD round trips for all defaults. |
| Browser and video | Ran `node --import tsx` with `tests/{studio-ui,studio-navigation,starter-previews,starter-review}.mjs`. Also checked all nine cards and reopened all nine customized plans in an isolated Chrome profile. The [comparison video](test-results/library-refresh/Library-Comparison.mp4) decoded with 654 consecutive frames. Peak sampled browser joint error below 3.2e−10 units. Original compiled programs and 120 Hz samples matched pre-edit hashes. No live API use. |
| Visual review | Inspected [timed poses](test-results/library-refresh/strip.png), [Cyrene poses](test-results/library-refresh/model.png) and [Library cards](test-results/library-refresh/ui/library.png). Refined run stride and framing, guard entry and thumbnails. Verified [offline review](test-results/library-refresh/review.html) playback and frame controls. User approval pending. |
| Viewer lifetime | `src/App.tsx` keeps one lazy viewer mounted. `src/pages/{MMDPage,ProfilePage}.tsx` and `src/types/motion-draft.ts` distinguish browsing from opening a plan. Hidden pages suspend rendering and playback. Refreshing the browser clears the viewer. |
| Navigation checks | `npm.cmd run build` and `node --import tsx` with each of `tests/{studio-navigation,studio-ui,dev-lab}.mjs` passed. Chrome preserved one canvas, selected model, camera, sampled joints, timeline and unfinished JSON with zero repeat model or motion requests. Opening a library clip or saved plan changed the motion. Before and after screenshots looked alike. User review pending. |
| Remaining | AI continuation excludes authored travel paths, including Run forward. Short clips simplify stride count, sway count or forearm motion. The mannequin has fixed palms. Use Cyrene for fingers. Secondary physics excluded. Vite warns about chunks over 500 kB. |
| Next action | Review the [nine synchronized pairs](test-results/library-refresh/review.html) with the user before further motion tuning. |

### How to resume and update this file

1. Read `AGENTS.md`, this checkpoint and the active stage. Check `git status --short` and inspect the relevant files before changing them. Preserve unrelated work already present in the checkout.
2. Use the latest user request to set scope. For a continuation, start at **Next action** and reproduce the recorded result. If a file or result has changed, verify the new state and correct the checkpoint.
3. At each handoff, replace the checkpoint in place. Include date, stage and step, finished work, project-relative paths, commands run, test counts, measured changes, unresolved defects and one concrete next action. For a blocked task, record the exact failure and the simplest reproducer. Keep the checkpoint short.
4. Mark a stage complete only after checking its acceptance criteria. Distinguish automated results, visual inspection and explicit user approval. Keep only current evidence links, never credentials. Use this file across chats instead of separate progress logs.

### Decisions and inputs

- Preserve `public/NoCommercial.vmd` and `public/Qieqie.mp4` in place as read-only references. Use `public/models/cyrene.pmx` for initial measurements. Rebuild each benchmark from source data or a new hand-written script. Keep runtime operators reusable across characters and dances.
- The local [reference manifest](test-results/qieqie-updated-sections/manifest.json) indexes 80 aligned VMD, JSON and video clips. Both source hashes and all 240 files were checked at reset. Use the relative paths above for the originals because the manifest's absolute paths refer to an older checkout. The split JSON uses left-handed coordinates. Use `tests/helpers/vmd-coordinates.mjs` and `tests/helpers/sample-vmd-rotation.mjs` to compare with the viewer. The originals and split data are Git-ignored. Keep all future test output outside this reference directory.
- Try hand-written scripts first to verify movement functionality. Then use live `gpt-6-luna` responses as needed to assess generation capability without requesting separate permission. Reuse responses for local debugging. The server reads credentials from the Git-ignored `.env.openai.local`. Keep the key out of source, browser variables, test output and this handoff.
- All paths and commands are relative to the repository root. No previous trials, work logs or saved plans are required.

### Local commands

Use Node.js 22 or newer. Install locked dependencies with `npm.cmd ci` if needed.

```powershell
node --import tsx --test tests/independent-tracks.test.mjs
npm.cmd run test:motion
npm.cmd run test:server
npm.cmd run check:server
npm.cmd run build
```

For visual checks run `npm.cmd run dev:server` and `npm.cmd run dev` in separate terminals. Open `http://localhost:5173/MMD` and use **Manual JSON**. The development viewer in `src/pages/MMDPage.tsx` exposes `__mmdQaProgress` and `__mmdQaBones` for deterministic sampling.

**Model choice** — Default to the mannequin for major body paths. Orange marks the model's right side and cyan its left. Both views use the same PMX skeleton and IK. Use **Cyrene** for fingers, shoe clearance and clothing. The mannequin is a second mesh on the same rig, so it cannot establish cross-rig portability. For video capture, choose `MOTION_VIDEO_MODEL=mannequin` (default) or `cyrene`. See [pose inspection](README.md#inspecting-poses).

## 1. Restore continuous motion

### 1A. First experiment

Start with a 1.2-second continuous rise of 0.7 model units. Set `continuous: true` and an explicit starting offset of zero on `place_body`. Run it twice on the same rig. In the second run add only a right `place_foot` target from 0.4 to 1.2 seconds with an explicit zero `from` and offsets of 0.1 right, 0.4 up and 0.6 forward. Keep procedural counterbalance disabled for this isolation test.

The pre-Stage 1 [compiler](src/engine/MotionCompiler.ts) collected timing points across clips. A foot transition could add a key at 0.4 seconds and another at 0.92 seconds when it reaches its target at 65% progress. The original [player](src/engine/MotionPlayer.ts) applied smoothstep between every shared pair of keys. Its slope is zero at each endpoint, so the rising body brakes at unrelated foot events.

Sample the center controller before inverse kinematics (IK) at 120 Hz and immediately to either side of both times. Plot height and speed for both runs. The center paths should agree within floating-point tolerance, with no extra stops. Separately inspect the solved knees and shoes after IK. Repeat with a wrist key added during an uninterrupted head turn.

**Measured baseline after reset** — Use `compileMotionPlan` and `MotionPlayer.update(t)` on the Cyrene PMX rig. Read the local Y offset of `センター` relative to its rest position. The rise runs from 0 to 1.2 seconds with zero lateral and forward travel. Estimate speed as `(y(t + 0.001) - y(t - 0.001)) / 0.002` in model units per second.

| Input | Compiled times (seconds) | Speed at 0.40 s | Speed at 0.92 s |
| --- | --- | ---: | ---: |
| Rise alone | 0, 1.2 | 0.77778 | 0.62611 |
| Same rise plus right foot | 0, 0.4, 0.92, 1.2 | 0.00386 | 0.00480 |

Both end at 0.7 units. Across 145 samples the maximum height difference is 0.0875 units. Reproduce these as diagnostics. For acceptance, compare the two trajectories with each other instead of hard-coding the old speeds. The improved curves may have different timing.

### 1B. Implementation order

Work through these changes in order. Compare the same input before and after each change.

1. **Separate tracks.** In [MotionCompiler](src/engine/MotionCompiler.ts), retain timing per bone and channel before merging poses. A position key should leave an unrelated rotation curve untouched. Preserve clip priorities, relative and absolute modes, unwrapped turns, and sparse input semantics.
2. **Interpolate through intermediate keys.** Use time-aware cubic Hermite curves for positions and quaternion splines for rotations. Align quaternion signs, normalize the result, and retain intermediate turn keys for full revolutions. Limit tangents near joint bounds, direction reversals and contacts to prevent overshoot.
3. **Make stops intentional.** Audit `transitionPose`, `place_foot` and the primitives in [MotionOperatorCompiler](src/engine/MotionOperatorCompiler.ts). Reserve early arrivals and flat intervals for requested holds, pauses and planted contacts. Preserve final holds, loops and deliberate sharp accents.
4. **Carry momentum across segments.** Extend `appendMotionProgram` and `compileMotionSequence` to preserve compatible incoming and outgoing velocities as well as poses. Maintain unchanged joints during a continuation. Test a rise into a turn, an arm sweep across a boundary, a release into a hold and a loop seam.
5. **Share sampling with export.** Evaluate the same curves in preview and [VMDExporter](src/engine/VMDExporter.ts). Convert viewer coordinates to MMD coordinates once at the file boundary. Reimport at VMD frame times and compare controller positions, rotations, foot contacts and timing. Test short segments, duplicate rounded frame numbers and large sequences.

**Acceptance** — The isolation tests pass, intentional holds stay still, and an exported movement retains its direction and timing. Record numerical errors and review the full movement at normal speed.

### Stage 1 results

The two original failures reproduced using an isolated copy of the checkout with the interrupted timing edits removed. The older `before/` capture lacked a matching plan, so the paired runs used fresh captures of identical [rise](test-results/stage1/rise.json), [head](test-results/stage1/head.json) and [sweep](test-results/stage1/sweep.json) scripts. The development mannequin used the Cyrene PMX rig and the same camera per pair. The [6.4-second video](test-results/stage1/comparison.mp4) runs at 1× and 30 fps. Chrome played through to the end with occasional dropped frames in headless playback. FFmpeg decoded all 192 frames. The final rerender matched all 196 after-capture images byte for byte, including four endpoints. [Half-speed sweep](test-results/stage1/sweep-half-speed.gif).

| Measure | Before | After |
| --- | ---: | ---: |
| Center drift from foot keys, mean / max (units) | 0.03792 / 0.08750 | 0 / 0 |
| Head drift from wrist keys, mean / max (rad) | 0.02264 / 0.04552 | 0 / 0 |
| Center speed at 0.40 / 0.92 s (units/s) | 0.00386 / 0.00480 | 0.77778 / 0.62611 |
| Center absolute acceleration, mean / max (units/s²) | 4.245 / 11.756 | 1.448 / 2.876 |
| Head absolute acceleration, mean / max (rad/s²) | 2.950 / 7.919 | 0.758 / 1.506 |
| Upper arm speed at 0.80 / 1.60 s (rad/s) | 0.00915 / 0.00915 | 0.61474 / 0.61474 |
| Upper arm absolute acceleration, mean / max (rad/s²) | 7.340 / 23.271 | 0.729 / 3.024 |
| Largest change between consecutive arm accelerations (rad/s²) | 24.319 | 1.528 |

- **Timing.** Controller samples at 120 Hz, ±1 ms for velocity and centered second differences for acceleration. Both center near-stops and all three head near-stops at the original cross-channel events disappeared (threshold 0.01 in the respective speed units). Both arm joins had less than 0.0008 rad/s difference between adjacent 1 ms velocity estimates. The final 0.4 s hold remained still. The curves share velocity, with no guarantee of continuous acceleration at every knot.
- **Support.** Measured solved ankle and knee positions and the lowest skinned mannequin shoe vertex at 30 Hz. In the bent-knee sweep, peak horizontal ankle drift stayed at 0.00297 units and peak penetration stayed at 0.02665 around 2.40 s. Mean penetration changed from 0.00627 to 0.00707. No knee reversals or lost contacts above 0.02 units. In the isolation rise from straight legs, the fixed support target was unreachable. The left sole still lifts 0.463 units at 1.20 s in both versions. Peak right ankle error increased from 0.286 to 0.303 units as foot timing changed. These are unresolved IK limitations.
- **Export.** Reparsed VMD with Three.js and replayed the resulting frame data. Maximum controller errors across 45 sample times were 2.93e-8 units and 2.98e-8 rad. [Post-IK comparisons](test-results/stage1/roundtrip.json) peaked at 3.73e-7 units on the right wrist at frame 65. Fractional durations include the next frame to retain the final pose, adding 16.7 ms in the 1.45 s test. A 64-segment export exceeded 10 MiB successfully. Tests also covered JSON reload, separate append versus sequence compilation, holds, reversals and closed loops.
- **Local rerun.** From the repo root run `node test-results/stage1/capture.mjs original`, then repeat with `after`. Run `node --import tsx test-results/stage1/measure.mjs`, then `node test-results/stage1/capture.mjs roundtrip`. These local QA tools and the frozen baseline are Git-ignored. The regression tests above use project dependencies.

## 2. Fit movement to the reference

Use short passages from the original recording, including the recovery and step around VMD frames 2521–2592. Verify alignment against the video. Include the lead-in and exit so a cut does not hide a bad transition. Use `tests/vmd-coordinates.test.mjs` for coordinate checks and `tests/capture-motion-video.mjs` for visual comparisons.

1. Evaluate the source on the same rig, coordinate system, floor and time base as the candidate. Extract root travel, pelvis and spine orientation, gaze, shoulders, elbows, wrists, knees, heels and toes. Identify foot plants, releases and changes in support.
2. Estimate a compact set of timed operator parameters. Fit root travel, timing, pelvis and support feet first. Then refine the spine, head, arms, free leg and hands.
3. Compile through the ordinary engine, solve IK and measure the result. Optimize bounded parameters and timing locally. Penalize joint error, orientation error, unwanted acceleration changes, sliding, ground penetration and broken transitions. Keep intentional impacts and direction changes.
4. Compare against withheld passages and a new scripted gesture. A reusable improvement should transfer beyond the passage used for fitting. Keep source playback as the comparison and the generated operator program as the candidate.

**Acceptance** — Both pose and timing improve over the initial fit without new contact defects. Review synchronized front, back and both side views, plus close views of ambiguous contacts. Keep visual acceptance separate from numerical scores.

### Stage 2 results

**Reference and timing.** Frames 2505–2607 span 3.4 seconds at 30 Hz, including 16 frames before 2521 and 15 after 2592. Both SHA-256 hashes match the manifest. [Verification](test-results/stage2/verification.json) compared 7,313 original keys against the three aligned split VMDs and converted JSON. Right-handed viewer coordinates use (x, y, −z) and (−qx, −qy, qz, qw). Model right is −X and forward is +Z. Ground is model Y = 0, equivalent to scene Y = −10 in the viewer. The same Cyrene skeleton, ordered PMX grants, 40-iteration leg and 3-iteration toe CCD chains drive both meshes.

The MP4's Blender counter showed 2521, 2551 and 2592 near 84.92, 85.93 and 87.31 s. The aligned WebM starts on 2521 but its decoded frame index can differ from the visible counter by two frames. Use the 30 Hz VMD clock for comparisons. At 2521 that clock reads 84.033 s. Original and fit share the same timestamps. Each primary video plays 103 samples including the last pose, then repeats them at one-third speed.

**Movement.** Root and center stay still in the VMD. Lower and upper body carry nearly the same translation. The hips bottom out at 2512, the arms sweep back during the rise and the bent torso lags the hips. Base spine roll approaches −57° while the neck counter-rotates. The upper spine is largely quiet. Head forward estimates gaze because the eye tracks provide no independent moving target. The left leg supports the right swing (release 2545, ankle apex 2551, landing 2557). Pelvis heading changes from about +66° at 2550 to near zero by 2565. The right leg supports the left release at 2571, skim near 2580, ankle apex at 2590 and landing at 2603. Support is inferred from shoe clearance and motion, without force data.

**Authoring.** The [61-operator baseline](test-results/stage2/baseline.json) was compiled and [solved](test-results/stage2/baseline-solved.json) before editing the engine. Existing placement limits constrain its travel. The [fitted program](test-results/stage2/main-optimized.json) uses 59 independent operators with 582 total control points including fingers. Each path uses normalized phase and three parameters. `travel_path` uses right, up and forward in model units. `turn_path` uses a local rotation vector in degrees. Target names come from RigCalibration. Keep intermediate turns below 180° for shortest-arc interpolation. Use these paths in standalone Manual JSON programs. They are excluded from the live generator's schema.

The estimator fits neighbourhood averages and sustained residual peaks against Stage 1 splines. It folds common hip and chest motion into center travel, places foot targets without doubling the child toe translation, then estimates joint turns and fingers. It scores bounded changes to pelvis and foot heights after solving IK, tests tilt and depth during sustained double support and refits wrist orientation. The program contains no VMD keys, source links or runtime lookup. [Same-refinement uniform fit](test-results/stage2/NoCommercial-2505-2607-stride1/metrics.json) averages 0.472 units. The adaptive fit uses more controls where needed. The local input is a short reference passage, so this measures reconstruction rather than text comprehension.

| Primary measure, mean / max | Manual | Fitted |
| --- | ---: | ---: |
| Major joints, model units | 3.238 / 7.561 | 0.143 / 0.418 |
| Percent of 20.633-unit floor-to-crown height | 15.695 / 36.644 | 0.694 / 2.026 |
| World rotations, degrees | 38.511 / 156.997 | 1.598 / 15.086 |
| Nine extrema, ms | 622 / 2500 | 41 / 100 |
| Wrists, units | 4.256 / 7.561 | 0.182 / 0.418 |
| Ankles, heel and toe probes, units | 2.778 / 6.550 | 0.147 / 0.277 |
| Joint acceleration, units/s² | 16.645 / 312.040 | 30.064 / 294.788 |
| Joint jerk, units/s³ | 241.906 / 17181.970 | 640.692 / 8924.269 |

**Tradeoffs and validation.** [Metrics with worst frames and timestamps](test-results/stage2/metrics.json) use 22 major joints. The worst wrist position is at 2545 (84.833 s), rotation at 2542 (84.733 s). Mean acceleration and jerk rose toward the reference's 31.324 and 917.127. The center channel differs by 4.580 units on average versus 1.868 before due to the travel representation. Root errors are zero. Maximum one-sided velocity differences at joins were 0.00189 units/s and 0.156°/s over 10 μs. No knee flips or near-stop samples in the main fit (speed below 0.05 when reference exceeds 1 unit/s). The endpoints still ease to rest.

With two samples above 0.08 for release and two at or below 0.06 for landing, both releases match. The right landing is one frame early and left one late. No extra events. At 120 Hz the worst IK miss is 0.061 units versus 0.053 in the source and 0.358 in the baseline. Source penetration reaches 0.260. Correcting it raises mean joint error from 0.054 before clearance refinement to 0.143. Ankle travel during low contacts includes pivots and skims. Peak right/left travel increased from 0.579/0.059 to 1.076/1.095 units, near the reference 1.079/1.122. Hand versus top and skirt triangle overlaps occur in 30/52 right/left frames versus 32/51 in the source, with one additional left overlap at 2514. This check covers selected materials only. Closing and reopening local SQLite reproduced all 103 solved poses exactly. [VMD reimport](test-results/stage2/optimized.vmd) peaked at 4.35e−7 units and 6.62e−6 degrees.

**Visual and transfer checks.** [Front](test-results/stage2/main-front.mp4) · [Back](test-results/stage2/main-back.mp4) · [Left](test-results/stage2/main-left.mp4) · [Right](test-results/stage2/main-right.mp4) · [Cyrene](test-results/stage2/main-cyrene.mp4). The fit follows the lean, delayed arm recovery and crossing step. The baseline stays too close to the origin and its feet roll inward. Browser and offline solved positions agreed within 1e−5 units on six landmarks per frame. [Playback](test-results/stage2/playback.json) and [decode counts](test-results/stage2/decode.log) are separate from visual review.

For [seven additional passages](test-results/stage2/held.json), both estimators saw every third frame and received the same contact and wrist refinement. Mean and peak position errors improved on the other 46 frames per clip. Whole-clip extrema timing improved on six, worsening from 100 to 108 ms at 280–349. [Double support](test-results/stage2/hold600-transfer.mp4) and 3310–3379 became debugging cases and are excluded from blind claims. Correcting double support raised mean error from 0.222 to 0.240 while eliminating the extra contact cycle. [High steps](test-results/stage2/hold2780-transfer.mp4) have an early release at the cut. Both this clip and [alternating steps](test-results/stage2/hold4150-transfer.mp4) have one ankle near-stop sample (2817 and 4177 respectively). Separate comparisons to an unrefined coarse fit showed worse mean position error on balance and weight shift, ambiguous repeated extrema on the pivot and up to 200 ms contact error in the [fast turn](test-results/stage2/recovery-transfer.mp4). The [original hand-written wrist flourish](test-results/stage2/salute-transfer.mp4) improved from 0.034 to 0.010 units and 222 to 28 ms. No cross-rig claim.

**Live AI.** One [in-place request](test-results/stage2/ai-request.json) to gpt-6-luna returned a [12-operator program](test-results/stage2/ai.json). The [separate comparison](test-results/stage2/live-transfer.mp4) shows the correct step order and peaks at 1.50 and 2.87 s. It omits most upper-body follow-through and requests small offsets. The 4.740-unit absolute error includes the requested in-place travel difference. This test does not establish AI reproduction of the fitted paths.

**Local rerun.** Run `node --import tsx tests/fit-motion.mjs public/NoCommercial.vmd 2505 2607` for complete input. Set `$env:OBSERVATION_STRIDE=3` for a sparse trial such as `node --import tsx tests/fit-motion.mjs public/NoCommercial.vmd 2780 2849 4150 4219`. Clear the variable with `Remove-Item Env:OBSERVATION_STRIDE` afterwards. The CLI writes under `test-results/stage2/`. Local QA scripts there include `fit.mjs main,2505,2607`, `transfer.mjs`, `report.mjs` and `verify.mjs` (Node with tsx). Use `node test-results/stage2/capture.mjs front back left right perspective cyrene feet hands`, then `node test-results/stage2/movie.cjs main/front main/back main/left main/right main/perspective main/cyrene main/feet main/hands` for primary footage. They use local Chrome, Playwright, canvas and FFmpeg. Preserve the frozen baseline and cached live response.

## 3. Add natural body mechanics

Start with `src/engine/RigCalibration.ts`, `src/engine/RigMotionResolver.ts`, `src/engine/primitives/lowerBody.ts` and `src/engine/primitives/upperBody.ts`. Extend `tests/foot-contact.test.mjs` and `tests/weight-balance-geometry.test.mjs`.

- Shift weight onto the supporting leg before lifting the free foot. Anchor planted shoes in world space, allow explicit pivots and release locks smoothly. Check knee direction, ankle range and sole clearance.
- Coordinate pelvis, torso and shoulders for counterbalance. Guide hands and feet along arcs with controllable intermediate targets. Protect joint limits and check for limb intersections.
- Provide adjustable anticipation, overlapping action, follow-through and settling. For a gentle wave, let gaze and weight shift lead the shoulder, elbow and wrist, then allow the fingers to relax. Respect a request for a still torso or a crisp stop.

**Acceptance** — A step, turn, crouch recovery and wave remain balanced at several tempos. A deliberately isolated gesture keeps the rest of the body still.

### Stage 3 results

**User review — 2026-12-15.** The user viewed the Stage 3 animations and marked them acceptable. The [balance estimate](test-results/stage3/balance.mp4), [turn onset](test-results/stage3/turn-wrist.mp4) and [wave transition](test-results/stage3/smoothness.mp4) remain documented for future refinement.

**Using the solver.** Ordinary operator programs use bind-pose measurements on a compatible PMX leg and toe chain. Root-relative adjustments keep the supporting shoe fixed during a stepped turn. A smooth bound on pelvis height respects leg reach and hinge limits. The calibrated ankle and sole orientation feed the thigh and knee solve before normal PMX grants, IK and deformation. The solver evaluates each timestamp independently. The [calibration](test-results/stage3/calibration.json) includes the bind transforms, hierarchy, IK chains and sole envelope.

Set `mechanics: false` for the original operator behavior. The optional `mechanics` object accepts strengths from 0 to 1 for `balance`, `coordination`, `anticipation`, `followThrough`, `relaxation` and `clearance`. Use `stillTorso`, `levelShoulders`, `steadyHead`, `planted` or `preciseStop` for explicit constraints. Set anticipation to zero for immediate action. A foot placement can specify `contact: "slide"`. Ankle rotations accept heel or toe pivots. Use consistent options across a joined sequence because options merge across its timeline. Legacy action lists, loops, fitted paths and unsupported rigs retain their original sampling when played independently. Overlapping explicit placements and turns do not get automatic turn steps. Use separate intervals for reliable planted turns.

**Evidence and separation.** The frozen compiler and identical [manual inputs](test-results/stage3/manual.json) cover 15 movements at three tempos plus the straight-leg rise. [Measurements](test-results/stage3/metrics.json) include solved 120 Hz maxima, means, worst frames, changes and contact events. Differences between independent versions describe motion change, not accuracy against a reference. The read-only [reference study](test-results/stage3/study.json) covered seven development passages. At 2505–2607 the right wrist, chest and pelvis speed peaks occurred at 2516, 2560 and 2602. The study motivated independent timing. No reference samples drive ordinary programs. Reproduced Stage 2 mean position error 3.238 → 0.143, rotation 38.511° → 1.598° and timing 622 → 41 ms. The unchanged fitted control has zero measured position change.

| Normal tempo unless specified | Earlier | Stage 3 |
| --- | ---: | ---: |
| Mannequin supporting shoe height on [rise](test-results/stage3/rise-perspective.mp4), units | 0.463 | <0.001 |
| Backward step ground penetration, units | 0.535 | <0.001 |
| Half-turn planted heel/toe travel, units | 1.848 | <0.001 |
| Forward step peak jerk, units/s³ | 80,100 | 1,372 |
| Forward step mean jerk, units/s³ | 84.1 | 96.3 |
| Half-turn peak jerk, units/s³ | 773 | 2,541 |
| Raised manual wave peak jerk, units/s³ | 5,426 | 7,275 |
| Forward reach target miss at the nearest 120 Hz sample, units | 0.00019 | 0.00026 |

The requested +0.7 rise exceeds available extension. The solver reduces pelvis travel and reports the constraint. Cyrene's supporting sole stays at its native 0.035 clearance, previously reaching 0.438. Contact events require two samples above 0.08 for release or at/below 0.06 for landing. Planted travel uses skinned heel and toe probes outside the same swing windows for both builds. Third differences of position magnify solver jitter. Some earlier turns had very low jerk because the feet rotated with the root. Fast turns now take alternating steps. The primary manual suite had estimated opposite-side load of 75–88% immediately before its 40 releases. Segment mass fractions, support hull and 120 ms linear forecast are estimates. The fast half-turn returns to flat double support with a 0.901-unit margin. Negative static margins in motion alone cannot establish a fall.

**Transfer and live generation.** [Eleven unfamiliar programs](test-results/stage3/transfer.json) cover diagonal walking, a left turn, duck and turn, shifting reach, asymmetry, isolation, an accent, joined segments, a combined greeting and mirrored leads. The greeting was subsequently inspected during free-arm refinement. [Additional validation](test-results/stage3/holdout.json) keeps four further independent inputs and three separate source windows at 952, 2023 and 4632. A three-step retreat, 127° turn, step with −81° turn and two waves, and rightward shifting reach retained planted contacts with no knee flips. [Synthetic proportions](test-results/stage3/proportions.json) varied width, shin and thigh lengths on the same rig. Peak IK miss stayed below 0.000001 units.

Two focused [live programs](test-results/stage3/ai.json) were cached and replayed unchanged on both engines. The 1.7-unit step now releases and lands. The fingertip sweep registers two cycles with the wrist 0.627 units above the shoulder at the end of the sweep. [Cached recovery](test-results/stage3/cached-perspective.mp4) is separate. Its minimum estimated static margin is −0.243. The [selected triangle check](test-results/stage3/clothing.json) covered 1,452 triangles per hand against 8,893 garment triangles at 30 Hz on 30 independent cases and the fit. No independent hits remained. The fit retained 30 right and 52 left intersecting frames. This excludes other garments and high-speed contacts between samples.

All 4,400 on-grid poses matched exactly after SQLite reopen. Six out-of-order seeks per program also matched. VMD reimport retained detected contacts, with peak position error below 0.000001 units and rotation error below 0.000007°. Seven programs required rounding the last export frame up by at most 16.7 ms. This verifies the local player. Other PMX runtimes can apply grants and IK differently.

## 4. Translate requests into choreography

Trace generation through `src/components/ChatPanel.tsx`, `src/services/api.ts`, `server/src/app.ts` and `server/src/generation.ts`. Inject mocked responses in `server/test/api.test.ts`. Run fitting, comparisons and regression tests locally without a key or billable requests.

Introduce a high-level plan for intent, handedness, targets, style, duration, overlapping actions and contacts. Resolve it deterministically into validated operators, trajectories and IK. Keep manual JSON available for precise control.

For “turn around gracefully, raise your right hand and wave twice,” test a four-second plan with a 180° turn from 0–1.8 s, a right-hand lift from 1.2–2.2 s, two wave cycles from 2–3.5 s and a settle from 3.3–4 s. Check direction, hand, count, overlap and final stance independently.

Align the generation contract, [server validation](server/src/plan-schema.ts) and [runtime types](src/engine/MotionProgram.ts). Test turns and multi-segment plans. Save the entire chain needed to replay a continuation, verify reopening in a fresh viewer and test request sizes against the API limit. Report invalid requests clearly without silently substituting a different movement.

**Acceptance** — The example passes its five checks from a scripted response. A saved continuation plays identically after reopening. Invalid plans and oversize requests produce actionable errors. Automated tests make no external calls.

### Stage 4 results

**User approval — 2026-12-16.** The user approved Stage 4 and requested the prompt for Stage 5.

#### Choreography and execution

In **AI → Generate Motion Plan**, try “Turn around gracefully, raise your right hand and wave twice.” Expand **Last choreography** to see the schedule. For deterministic local playback, paste the [resolved program](test-results/stage4/primary.plan.json) or [full continuation](test-results/stage4/chain.plan.json) into **Manual JSON → Apply JSON Motion**. The [independent manual target](test-results/stage4/manual.json) uses slightly different mechanics and a region target. The following is the decoded high-level intent for the scripted case.

```json
{
  "duration": 4, "initial": "new", "frame": "character",
  "style": "graceful", "stop": "soft", "isolation": "none",
  "feet": "free", "finish": "relaxed",
  "events": [
    { "type": "turn", "degrees": 180, "start": 0, "end": 1.8 },
    { "type": "arm", "side": "right", "target": "raised", "start": 1.2, "end": 2.2 },
    { "type": "wave", "side": "right", "cycles": 2, "start": 2, "end": 3.5 },
    { "type": "arm", "side": "right", "target": "relaxed", "start": 3.3, "end": 4 }
  ]
}
```

- **Contract.** The client requests `format: "choreography"` from `/api/generate/plan`. The provider returns a strict `result` containing intent or an unsupported reason. The server removes null optional values, validates structure and dependencies, and returns `intent` and a resolved `plan`. Clients omitting the format retain the single-program contract. Inspect [schema and planner](server/src/choreography.ts), [prompt](public/MotionPlanPrompt.txt) and [request, intent, operators, errors and sizes](test-results/stage4/responses.json).
- **Time.** Seconds from the start of the new request. Duration 0.5–30 s, 1–40 ordered events of 0.1–5 s. The model encodes then/after as successive windows, before in reverse order, while as overlap and simultaneous actions with equal starts. The planner treats windows as mandatory. Keep omits changes to the held channel. A hold blocks all competing events during a pause. Only restricts the channels via isolation. Repetitions are whole cycles, 1–5 per wave, minimum 0.36 s each. Tempo follows from cycles and duration. The planner rejects competing targets, insufficient time and unsafe cuts. It does not independently interpret prose.
- **Space and contacts.** Sides are anatomical. Incremental turns in degrees use positive right, negative left and default +180° for “around”. Forward follows the new heading. Steps add model-unit displacements per foot, bounded to ±2 forward and ±1.5 right in total. A slide is explicit. Foot lift (0–1.5), center height (−4 to 0) and lateral shift (±1 right) are absolute offsets. Lean is positive forward in degrees. Pivot specifies heel or toe and yaw. Planted feet prohibit stance changes. Free feet allow procedural support transfer. The rig solves contacts, reach and IK. In the turn-then-step case it reported a 0.073-unit downward pelvis adjustment at 3 s.
- **Style and pose.** Natural, graceful, gentle and energetic default to intensities 0.60, 0.65, 0.35 and 0.95. Optional intensity, preparation, follow-through and amplitude range from 0 to 1, with positive wave amplitude defaulting to 0.38 + 0.4 × intensity. Sharp stops suppress follow-through. A raised hand reaches beside its own head using calibrated arm length. Forward reaches from the chest. Rest restores the bind arm. Relaxed explicitly lowers the arm. Hold retains the reached pose. Wrist isolation uses only wrist targets, while torso isolation suppresses secondary torso movement.
- **Continuations.** New requests replace the draft after successful validation and compilation. Continue inherits a held operator plan. Only segment count, signed heading, hand states, foot offsets and center go to the generator as prior context. The application retains the complete timeline, scopes mechanics to the intended segments and merges only the new fragment. Generated targets use absolute pose space and relative turns. Legacy numeric deltas retain their behavior. One program supports 0.5–5 s and 1–100 operators. Stored sequences have 2–64 segments of 0.25–5 s, with continuation required only after the first. The eight-second example splits at 4.8 s between actions. Profile saves the full chain. Save before refreshing the page.
- **Limits.** The summary cannot describe arbitrary manual joint poses or moving exits. Generated continuations require a held predecessor. Raw VMD, looping clips and fitted paths remain playable independently. Camera, world and object targets, complex hand shapes, contradictory foot constraints and overlapping groups with no safe cut in five seconds are outside this planner. An invalid response, missing context, excessive request or failed compile leaves the prior playable draft in place.

#### Evidence and acceptance

[Before changes](test-results/stage4/baseline.json), the single operator program succeeded. Injecting a sequence, an eight-second program, a semantic continuation or high-level choreography returned 502. A 2.6 s continuation saved only its last second and failed in a fresh viewer. A later torso setting changed an earlier pelvis position by up to 0.784 units. The [new tests](tests/choreography.test.mjs) protect the preceding poses. During development, the long sequence exposed a 0.712-unit center jump and lowering could erase part of the second wave. Blending procedural targets before IK, placing cuts in gaps and inheriting the held arm fixed these cases.

[Thresholds](test-results/stage4/criteria.json) were set from the manual target, calibrated sole height and sampling precision. [Solved measurements](test-results/stage4/metrics.json) use PMX grants, IK and skinned soles at 120 Hz. Frame numbers use a 30 fps timebase. The scripted and revised live primary passed all five checks.

| Requested | Observed |
| --- | --- |
| +180° turn, 0–1.8 s | Signed +180°, travel 180°, final heading 180°. The mirrored case accumulated −180°. |
| Right hand up, 1.2–2.2 s | From 2.2–3.3 s the wrist and distal middle finger were at least 0.629 and 2.170 units above the shoulder. The other wrist stayed at least 3.704 below its shoulder. |
| Two waves, 2–3.5 s | Four alternating extrema at 2.192, 2.558, 2.933 and 3.308 s then neutral. The chest-relative residual after removing neutral forearm motion was −0.629 to +0.654 units, above the 0.28 magnitude threshold. |
| Overlaps 0.6, 0.2, 0.2 s | Measured 0.600, 0.200, 0.200 s within the two-frame tolerance. Root speed over 1°/s and arm-to-shoulder and wrist-to-elbow speeds over 0.5°/s gave the scheduled outer boundaries even across the full clip. Secondary torso movement and brief reversals do not define these boundaries. |
| Lower from 3.3–4 s and hold | Final right/left wrists 5.010/4.921 units below shoulders, both soles 0.035 above ground, estimated static margin +0.895. Peak speed over the last millisecond 0.079 units/s, then stationary without looping. |

Right shoe release to landing was 0.142–0.342 and 1.042–1.242 s. Left was 0.592–0.792 and 1.492–1.692 s. The sole threshold is crossed about 56 ms after planned release and 32 ms before the swing ends. No unintended stop or knee reversal was flagged. The main acceleration peaks occur during weight transfer. The table reports primary dynamics in model units and seconds unless indicated otherwise.

| Measurement | Mean | Maximum | Peak time and frame |
| --- | ---: | ---: | --- |
| Joint speed | 2.458 | 17.652 | Right wrist, 3.750 s, F112.5 |
| Angular speed (°/s) | 58.529 | 585.604 | Right ankle, 0.233 s, F7 |
| Acceleration | 30.358 | 292.460 | Right knee, 1.125 s, F33.75 |
| Jerk | 790.963 | 9185.735 | Left knee, 1.450 s, F43.5 |
| Planted shoe travel | <1e−12 | <1e−12 | Right heel, 2.075 s, F62.25 |
| Unintended planted lift | <1e−12 | <1e−12 | Left, 0.442 s, F13.25 |
| Penetration | 0 | 0 | None |
| Leg IK error | 3.626e−7 | 3.626e−7 | Left, 0.600 s, F18 |

- **Control and visual quality.** The identical manual input showed zero positional change. All [61 prior plans and 4,400 poses](test-results/stage4/regression.json) remained within 1e−6 units and 1e−5°. Different arm targeting, arc and style in the scripted case shifted major joints by mean/peak 0.0113/0.1809 units (0.055/0.877% of height, right wrist at 2.567 s, F77) and 0.293/4.067° (right wrist at 2.933 s, F88). Minimum moving static margin was −0.187 at 1.158 s versus −0.190 manual and −0.139 on the different Stage 3 fast turn. This is a balance diagnostic only. Footwork looks brisk, with some arm spread after lowering. The mannequin and Cyrene share a rig. [Selected garment triangles](test-results/stage4/clothing.json) showed no sampled hand intersections. Cloth dynamics and a different skeleton are untested.
- **Coverage.** All 19 positive development fixtures resolved. Nine negative fixtures returned 422. [Four additional scripted cases](test-results/stage4/fresh.json) exercised a −135°/pause/+45° reversal, asymmetric raised hands and release, a backward step followed by a +60° turn, and four isolated left wrist cycles. The two pause cases held still. Gentle and energetic fingertip ranges were 1.051 and 1.509 units at the same tempo. Sharp and soft stops differ subtly. Scripted cases establish deterministic execution only.
- **Language.** Four [live viewer calls](test-results/stage4/live.json) used gpt-6-luna. The first primary lasted 3 s with an early lift. The first mirror requested planted feet during a turn and was rejected. After clarifying overlap arithmetic and foot freedom in the prompt, [fresh primary](test-results/stage4/provider3.json) matched the four-second schedule and [fresh mirror](test-results/stage4/provider4.json) made a −180° left turn and two left waves in 4.6 s. No provider response was repaired. The sample is small.
- **Storage and export.** A right step, −90° turn with right lift, then two right waves and lowering played once in 6.4 s. Holds and contacts matched. Across joins at 1.6 and 3.6 s, the largest position difference between samples ±0.1 ms was 5.46e−7 units with a 0.00546 units/s velocity difference. [Profile and fresh page](test-results/stage4/viewer.json) matched at 17 nonchronological samples including restart. The [actual download](test-results/stage4/viewer.vmd) was parsed locally and replayed via Manual JSON at 15 grid samples with peak joint error 3.48e−7 units. Extension to 7.4 s, remount, independent restart, missing predecessor, invalid middle, reach error and rate-limit handling passed. [SQLite reopening and VMD](test-results/stage4/verification.json) covered 29 entries, 3,205 grid poses and 610 additional seeks including extrema, contacts and joins. SQLite samples matched exactly. Peak VMD major-joint errors were 6.54e−7 units and 6.39e−6°, with matching contacts. Three off-grid endings rounded up 8.33–16.67 ms.
- **Limits.** [UTF-8 boundaries](test-results/stage4/boundaries.json) at 299,999 / 300,000 / 300,001 bytes returned 200/200/413 for generation and update and 201/201/413 for creation. Valid JSON with non-ASCII and escaped text used trailing whitespace to isolate the transport boundary. The 2,000-code-unit prompt body started at 4,697 bytes and the 64-segment save at 251,803. Rejections preserved stored data. The browser checks byte length before upload. Prompts allow 1–2,000 trimmed UTF-16 code units and five generations per minute. A 74-byte request produced a 22,585-byte response and 21,740-byte save with 264 operators in six segments. The request limit does not constrain response length. The production JS bundle grew from 417.41 to 449.17 kB gzip with shared validation.
- **Reproduction.** After the four commands in the checkpoint, run `node --import tsx tests/stage4-viewer.mjs` and `node --import tsx tests/stage4-verify.mjs` from this checkout. These use injected responses, disposable SQLite, Chrome, Playwright and local fixtures. The browser test used `http://127.0.0.1:5264/MMD` temporarily. The [offline review](test-results/stage4/review.html) includes [frozen/manual/scripted](test-results/stage4/primary.mp4), [mirror](test-results/stage4/mirror.mp4), [order](test-results/stage4/order.mp4), [chain](test-results/stage4/chain.mp4), [long](test-results/stage4/long.mp4), [live](test-results/stage4/live.mp4) and close views. [Playback checks](test-results/stage4/playback.json) decoded 1,565 frames including endpoints across 11 clips. Chrome finished 22 runs at 1× and 0.5× with zero reported drops. Rendered bone positions agreed with the sampled rig within 5.57e−15 units.

## 5. Build a reusable movement library

Start with parameterized walks, steps, turns, weight shifts, leans, rises, crouches, waves, reaches and pointing. Add dance sweeps, rolls, spins and transitions. Describe entry and exit pose, velocity, support foot, duration, amplitude and contact rules for each pattern. Apply styles such as elegant, energetic, gentle or playful through timing and motion parameters.

Test blending across patterns and body proportions. When the library covers enough varied movements, evaluate motion matching against the same scripted benchmarks. Consider a dedicated motion model only after collecting a diverse dataset and defining an evaluation split across distinct motions.

**Acceptance** — Compose a turn, step and wave from reusable entries at two tempos. Check support contacts and transition velocity against the stage 1 tests. Compare with a second calibrated rig before claiming portability.

### Stage 5 library and results

**User approval — 2026-12-16.** The user approved Stage 5.

**Try it.** Open [the offline review](test-results/stage5/review.html). The two benchmark tabs share a camera and a single 30 fps clock per pair. In the development viewer, paste [six seconds](test-results/stage5/natural6.json) or [four seconds](test-results/stage5/natural4.json) into **Manual JSON** and click **Apply JSON Motion**. For language generation, sign in, select **AI**, enter the following instruction and click **Generate Motion Plan**. Change the final sentence to compare tempos.

> Turn 90 degrees to your right, take one step forward with your right foot in the new direction, then raise your left hand and wave twice. Lower your hand and settle. Take six seconds.

#### Authoring and composition

[Intent and validation](server/src/choreography.ts) and [pattern definitions](server/src/movement-library.ts) drive the existing structured response schema in `generation.ts`. The authenticated `/api/generate/plan` route decodes an intent. The server expands it into validated absolute operators with segment-relative winding and **numeric** style settings. The browser sends only a bounded description of the held state. `PlanChain` completes the ancestry before preview and saving. `MotionCompiler` and `MotionOperatorCompiler` keep independent tracks. The calibrated reach solver provides the endpoint, then `BodyMechanics` adds the moving arc, support and coordination before `LegMechanics` projects the pelvis and solves the hinges. `MotionPlayer` and `VMDExporter` share the tracks. Profile stores the complete resolved operator sequence. Replay never queries a style or a provider. Existing programs without `mechanics.phrasing` retain their original behavior.

Every entry uses seconds from the current message, required start and end, anatomical sides and the current character heading. Unless specified, it inherits held targets and stationary plants. Compatible controller tangents are shared across adjacent keys. Flat intervals, reversals, held endpoints and planted contacts have zero tangent on that channel. Free limbs, weight loading, gaze and recovery can cross event boundaries. No independent input velocity is required. A hold stops all motion. Version 1 links automatic cuts within one message, while a follow-up starts a new mechanics layer. Previous whole-body poses blend into newly claimed channels over at most 0.32 s, including changes in knee extension reserve. Authored timing and final targets remain fixed.

| Entry | Entry pose, support and controls | Exit and overlap |
| --- | --- | --- |
| `step`, `walk` | Both feet down. Step adds ±2 forward and ±1.5 right model units to the moving foot, subject to the same cumulative bounds. Walk specifies first side and 2–6 alternating steps of at least 0.36 s each. Signed stride magnitude 0.15–1 is measured beyond the opposite foot. | Load the opposite side, swing and replant. Walk alternates the support side. Slide suppresses the lift when requested on a step. Allow arm and torso gestures. No simultaneous stance command. |
| `turn`, `spin` | Free stance with feet down. Relative turn ±360° maximum, nonzero, at least 1 s per 180°. Spin is one signed 360° stepping turn, right positive. | Turn about the incoming ankle midpoint. Alternate the leading and following shoes in pairs of at most 95° each. Each shoe swings during 16–89% of its slot. Keep winding, stance and new heading. Arms may overlap. |
| `foot`, `pivot` | Lift to absolute height 0–1.5 units while the opposite foot stays down. Heel or toe pivot ±35°. | Land with height zero before another step or turn. Pivots rotate about their selected anchor. Explicit planted feet exclude stance actions. |
| `shift`, `height`, `crouch`, `rise` | Share one center channel. Shift sets ±1 right, height sets −4 to 0 up. Crouch deepens to 0.1–4 below rest. Rise starts below rest. | Keep feet unless independently commanded. Rise returns to standing. Center targets remain subject to leg reach and balance correction. May overlap a lean or hand gesture. |
| `lean`, `roll` | One torso channel. Pitch −20° to +30° forward. Roll traces a pitch and roll circle toward the named side for 1–3 cycles, radius 16° times amplitude. | Lean holds until changed. Roll uses four beats per cycle plus a return to upright, minimum 0.12 s per beat. Support follows the concurrent stance. |
| `arm`, `reach`, `point`, `sweep` | Left, right or both, one target per arm. Arm can raise beside the head, reach forward, lower or return to bind. Reach and point take at least 0.22 s. Sweep visits forward and outward in the order that ends in the requested direction, at least 0.44 s. | Keep the target. Point extends the index and curls the other fingers. Subsequent arm targets release the shape. Chest offsets scale with measured arm length. May overlap locomotion, an independent arm or a compatible wrist wave. |
| `wave` | Raised hand or explicit wrist isolation. 1–5 full cycles, at least 0.36 s each. Complete the raise by the first quarter. Start releasing no earlier than the final 30% and finish after the cycles. | Two alternating extrema per cycle then neutral. Wrist isolation suppresses whole-body response. Otherwise a smaller elbow response, chest sway and recovery accompany the hand. |
| `transition`, `hold` | Exclusive intervals. Transition needs both feet down. Hold inherits every pose. | Transition straightens, recenters and releases both hands over the existing stance. Hold preserves the pose and zero velocity. Neither silently returns the feet to origin. |

The general event window is 0.1–5 s, with 0.5–30 s per request, 40 events and 100 expanded operators per segment. Use a free boundary every five seconds. Complete chains allow 64 segments. Generation keeps the 2,000-code-unit prompt, 300,000-byte request and five-per-minute limits. Incompatible actions, missing support, unsafe reach and oversized continuations fail before replacing the draft. Distances for explicit placements remain model units. Clearance and load scale with hip width, and the reach solver measures the upper arm and forearm. A 0.75 default preparation reserves 7.5% of a step for loading, 16.5% when starting at time zero. The turn slots and planted heel/toe controls are separate from this delay.

Normalized reach, sweep and roll amplitude defaults to 0.65, range 0.1–1. Wave amplitude is positive through 1 and defaults to 0.38 + 0.4 × strength. Strength, preparation and follow-through accept 0–1. Natural strength is 0.60. Elegant (also graceful) uses a wide arc and little bounce, energetic advances the accent and increases foot clearance, gentle delays it and reduces excursion, playful emphasizes the head tilt, chest and vertical spring. Sharp stops delay the arm accent and remove follow-through. Four-second fingertip ranges were 1.023 gentle, 1.269 elegant, 1.362 playful and 1.486 energetic units at identical times and counts. The sharp and soft energetic lifts peaked at 29.0 and 25.0 units/s across the measured joints. The largest differences occur during approach and release.

#### Evidence and limits

[Stage 4 footage](test-results/stage4/primary.mp4) showed brisk feet and an extended resting arm. [Original Qieqie views](test-results/stage5/ref.jpg) and [VMD frames 2505–2607](test-results/stage5/reference.json) showed the hips leading the arm recovery with alternating foot support. No reference keys drive the library. I captured the six-second and then four-second [Manual JSON inputs](test-results/stage5/frozen.json), 120 Hz solved poses and [original six](test-results/stage5/baseline6.mp4) and [four](test-results/stage5/baseline4.mp4) before editing the application. Both routes already expressed the requested sequence. The same natural intent windows were injected through the endpoint for Stage 5. Cyrene PMX, origin, floor, lighting, azimuth −1.14 rad, elevation 0.10 rad, target height 10 and distance 43 match within each benchmark. Samples include both endpoints at i/120 s and video at i/30 s. Linear measurements use model units and seconds.

| Measured after PMX grants and IK | Six seconds | Four seconds |
| --- | --- | --- |
| End of turn, step, lift, wave and release (s) | 1.5, 2.7, 3.6, 5.1, 6 | 1, 1.8, 2.4, 3.4, 4 |
| Stage 5 release → landing, right then left during turn (s) | 0.217–0.592, 0.967–1.342 | 0.150–0.400, 0.650–0.900 |
| Right forward step off ground (s) | 1.767–2.567 | 1.175–1.708 |
| Left wave extrema (s) | 3.792, 4.158, 4.533, 4.908 | 2.525, 2.775, 3.025, 3.275 |
| Joint speed mean / peak, Stage 4 → 5 | 1.295 / 13.69 → 1.317 / 13.89 at 3.125 s | 1.875 / 20.53 → 1.935 / 21.12 at 2.083 s |
| Angular speed mean / peak (°/s) | 26.65 / 351.36 → 28.44 / 308.14 at 0.400 s | 39.50 / 527.08 → 42.27 / 462.17 at 0.767 s |
| Acceleration mean / peak | 9.44 / 107.36 → 9.30 / 77.24 at 0.383 s | 19.67 / 232.34 → 19.73 / 166.86 at 0.258 s |
| Jerk mean / peak | 145.88 / 4366 → 123.51 / 3039 at 2.708 s | 439.51 / 9817 → 381.14 / 7187 at 1.808 s |
| Largest one-sided velocity difference over 0.1 ms | 0.00963 → 0.00842 | 0.02192 → 0.01895 |
| Lowest estimated static margin | −0.098 → +0.003 | −0.340 → +0.001 |

- **Contacts and movement.** Both versions turned +90°, stepped 1.300 units along the new local forward axis and made two complete left waves. The mirrored performance turned −90°, stepped left and waved right. Stage 5 wrist height stayed at least 0.558 above shoulder during the waves. Both wrists ended more than five units below their shoulders. Average final horizontal wrist offset from the upper arm fell from 2.57 to 2.18. Single-support estimates favored the other foot at every release. Final estimated margin was +0.730. These estimates cannot establish dynamic balance. In all 20 [solved cases](test-results/stage5/metrics.json) peak planted heel/toe drift was below 5e−15, peak ankle IK error 3.63e−7, with zero measured penetration and no flagged unintended stops or knee flips. The 0.06/0.08 sole thresholds mark apparent landing and release within a swing. Deliberate loading delayed first detectable forward-step motion by 92/58 ms while preserving both endpoints. Earlier motion in the opposite arm and pelvis carries across the join.
- **Continuity.** [Join and timing details](test-results/stage5/acceptance.json) include ±1 ms position and angular velocity comparisons. The six/four-second peak angular differences were 0.037/0.083 rad/s at this interval. These include acceleration, so the isolated Stage 1 arm result is not a universal tolerance. The 0.1 ms solved velocity differences above shrink with the sampling interval. Stage 1 isolation, holds and through-tangents passed independently. At the six-second lift-to-wave join the fastest sampled point changed from 0.005 to 0.110 units/s. The 0.6 s deliberate pause had zero drift. Major-joint deviation from Stage 4 averaged 0.78/0.79% of stature and 2.87° at the two tempos. Peak deviation was 14.17/13.92% at the previously spread left wrist. The gesture target is unchanged. Peak speed rose slightly with the longer wrist path.
- **Visual review.** In [the comparisons](test-results/stage5/review.html), the free arms settle earlier, the right foot has longer to rotate and the elbow follows the wave. The four-second lift still looks brisk. Small changes in style are easier to see at half speed. I widened the free-arm clearance after the initial four-second version intersected Cyrene’s garment at 13 sampled frames. [Final checks](test-results/stage5/clothing.json) found no hand hits on the selected garment triangles at 30 Hz. This excludes cloth dynamics and untested surfaces. [Altered proportions](test-results/stage5/proportions.json) exercised a wider bind with shorter legs. The second character PMX is byte-identical to Cyrene and the mannequin shares its skeleton. Cross-rig portability remains unverified.
- **Generalization.** [Independent combinations](test-results/stage5/fresh.json) included a backward walk with a forward point, pause and torso roll, and a backward lean into a left turn, diagonal step and three bilateral waves. The first point exceeded rig reach. Reducing forward extension from 0.93 to 0.82 arm lengths and adjusting the lateral and vertical offsets fixed the rerun. That case is now a regression case. The diagonal greeting passed on the first execution. Other controls include opposite starting loads, a held lean, overlapping step and lift, spin across a segment cut and a legacy straight-knee continuation. The saved chain briefly reached a static margin of −0.186. [Language checks](test-results/stage5/live.json) used three focused calls. The six-second response padded the end with a 1.4 s hold. The [initial four-second response](test-results/stage5/provider2.json) continued the previous stance, so the cumulative step failed with 422. After prompt clarification the [fresh four-second response](test-results/stage5/provider3.json) chose a new plan against the same prior. Both playable outputs met order, count, duration and contact checks. The latter’s 0.4 s lift peaked at 31.69 units/s and jerk 17,343 units/s³. No general language success rate follows from this sample.
- **Reuse.** [Viewer](test-results/stage5/viewer.json) checked a new page, Profile, 17 random seeks, further continuation from 6.4 to 7.4 s, remount and rejected drafts. Downloaded [VMD](test-results/stage5/viewer.vmd) reimport differed by at most 3.41e−7 units at 15 browser grid samples. [SQLite and VMD](test-results/stage5/verification.json) covered 3,044 grid samples and 578 extra seeks. SQLite matched exactly, VMD peak errors were 4.63e−7 units and 5.67e−6° with identical contacts. [Final replay](test-results/stage5/replay.json) checked 12,116 solved samples and five additional endpoint versus Manual JSON previews. [Regression](test-results/stage5/regression.json) covered 61 earlier and 29 Stage 4 controls, 7,605 poses. [Playback](test-results/stage5/playback.json) covers 20 synchronized files and 3,032 decoded frames. Chrome completed all 40 runs at 1× and 0.5× with zero reported drops and a maximum render-to-sample discrepancy of 7.22e−15 units.
- **Motion matching.** An [offline retrieval screen](test-results/stage5/retrieval.json) compared 5,582 six-second and 5,642 four-second original VMD windows to the same manual targets. Every third frame was measured relative to the initial pelvis and yaw. Score is six-landmark RMS distance plus 10% of stature times foot-contact disagreement. The nearest windows began at frames 1041/1040, had 3.19/3.04 units RMS versus 0.69/0.69 for the library and failed the required waves and turn. This tests nearest full passages only. A larger varied corpus is needed to test transition search. Keep matching out of runtime and defer training until a diverse dataset and an independent motion split exist.

**Reproduce locally.** After the checkpoint commands run `node --import tsx` with `tests/stage5-viewer.mjs`, `tests/stage5-verify.mjs`, `tests/stage5-acceptance.mjs`, `tests/stage5-replay.mjs`, `tests/stage5-regression.mjs`, `tests/stage5-reference.mjs`, `tests/stage4-clothing.mjs --stage5`, `tests/stage5-capture.mjs` and `tests/stage4-review.mjs --stage5` in order. The review uses local Chrome, Playwright, FFmpeg, the preserved files in the ignored evidence directories and the existing review HTML. The default tests are key-free. Cached sanitized live results are reused by verification.

## Evaluation for every stage

| Question | Evidence |
| --- | --- |
| Does it flow? | Track speed, angular velocity, acceleration and abrupt changes in acceleration. Count unintended stops and compare velocities across joins. |
| Does it match? | Measure joint position error relative to body height, rotation error in degrees and event timing error in milliseconds. Check the silhouette and rhythm at normal speed. |
| Is support believable? | Measure planted shoe travel, floor penetration, missed contacts and knee or ankle reversals after IK. |
| Does it survive reuse? | Compare direct playback, saved and reopened plans, and reimported VMD at the same timestamps. |
| Did the request succeed? | Establish a baseline with a hand-written script. To evaluate AI capability, ask for the same movement in plain language and compare the generated playback against the baseline for action order, direction, repetition count, duration and style. |

Use the same rig, cameras, sample times and input for paired comparisons. Report averages and worst frames so short defects remain visible. Run the local checks above alongside the visual review.
