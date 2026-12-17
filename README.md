# mmd-viewer

AI-assisted MMD motion generation with a React viewer and a Fastify API. Accounts can save, load, update, and delete private motion plans.

Start with the [motion roadmap and current checkpoint](MOTION_ROADMAP.md) to continue engine work in a new chat. The Qieqie source files and aligned clips are reference material. Use locally authored movements for development.

## Requirements

- Node.js 22 or newer (the server uses the built-in SQLite module)
- npm
- An OpenAI API key only for live AI generation

## Setup

```bash
npm install
```

The optional project-root `.env` file can override these defaults.

```text
PORT=3001
DATABASE_FILE=./data/mmd-viewer.sqlite
```

The database file and tables are created automatically on the first server start. Git ignores SQLite files and `.env`.

### Local development and optional OpenAI generation

The development viewer opens in **Manual JSON** mode with a paused sample. The built preview opens in **Builder** mode. Both run locally without an account or API key. Tests use local inputs and mocked responses.

For live generation, edit or create `.env.openai.local` in the project root. Paste your key immediately after the first equals sign, save and restart the API server.

```dotenv
OPENAI_API_KEY=
OPENAI_MODEL=gpt-6-luna
```

This file is Git-ignored. Keep the key server-side and never use a `VITE_` prefix. Existing shell variables take precedence over the local file. Sign in, select **AI** and choose **Generate Motion Plan** or **Generate Raw Motion**. Each submission can incur a charge. The server makes a single OpenAI Responses API request with low reasoning effort and a capped output budget. It checks the returned plan or keyframes before playback. It sends the request text and motion instructions, with the control bone list for raw motion. It does not upload the Qieqie files.

Start the API and frontend in separate terminals:

```bash
npm.cmd run dev:server
npm.cmd run dev
```

Open `http://localhost:5173/MMD`. Vite forwards `/api` requests to Fastify on port 3001. The header links to sign in, create an account, and your profile. Signing in or registering opens the profile, where you can change your nickname and save, open, rename, or delete motion plans. The current generated or pasted plan remains available when you move from the studio to the profile. Saved plans belong to that account. AI generation requires sign-in. Direct keyframe motions and raw VMD JSON can be played but are not stored in the plan library.

## Using the studio

- **Builder** lets you set any starter to 0.5–5 seconds and choose Mild, Medium or Strong. **Apply motion** plays the result and opens its timed operators for editing in **Manual JSON**. Reapplying Builder regenerates the selected preset, so save any manual changes you want to keep first.
- **Library** opens nine locally authored motions. **My profile** saves the resolved programs. Older saved action plans still play with their original movements.
- **Manual JSON** accepts pasted text, dropped JSON files and the file picker. Ctrl/⌘ + Enter applies the editor. Use the reset icon to load the current plan back into the editor. Large files play directly without filling the text area.
- **Playback** supports scrubbing, jumping to either end, repeat and preview speed. Space toggles playback when a field or button does not have focus. Preview speed does not change the exported motion. Use **Save** to name and store a plan in your profile. Download raw keyframes as VMD before leaving or refreshing the app.
- **Guide** in the header explains camera controls, generation and saving. Use the menu on mobile. To review the built UI locally, run `npm.cmd run build` and `npm.cmd run preview` with the API running.

### Library movements

The [catalog](src/starters.ts) supplies both Library and Builder. Each [program](src/starters/) schedules overlapping body, hand and foot movements as fractions of its duration. The resulting JSON stores times in seconds.

| Group | What to look for |
| --- | --- |
| Gestures | Friendly wave lifts the right hand, waves twice and lowers it. Gentle bow shifts the hips back and pauses before straightening. Switch to Cyrene to see the two fingers in Peace sign. |
| Movement | Run forward travels from behind the origin to a two-foot stop. Dance sway shifts the hips and lets the wrists follow. Low crouch reaches both arms out as the hips sit back. |
| Combat | Fight stance steps into a left lead. Quick jab extends and retracts the left hand. Uppercut dips and drives the bent right arm up. Both strikes recover to guard. |

The run uses `mechanics.solveTravel` to solve the legs against authored foot and center paths. Existing paths keep their original playback unless explicitly opted in. AI continuation cannot use a travel path as its starting pose. Below one second the run uses two strides, and below 1.4 seconds the sway uses two weight shifts. A short wave keeps both wrist cycles with a simpler forearm arc.

## Inspecting poses

Open **/MMD**. The mannequin shows the character's right joints in orange and left joints in cyan. The dark mark indicates the front of the head. Use the floor grid to spot sliding, **Hide controls** to collapse the composer or **Focus view** to clear the stage. Esc exits focus view. Switch between **Mannequin** and **Cyrene** at the upper left without restarting playback. The built preview defaults to Cyrene.

The mannequin shares Cyrene's PMX skeleton, including its solved leg joints. Keep `public/models/cyrene.pmx` available. Use Cyrene for individual fingers, actual shoe contact and costume clearance. The mannequin has simplified hands and feet. `tests/capture-motion-video.mjs` uses the mannequin by default. Set `MOTION_VIDEO_MODEL=cyrene` for a character comparison. `tests/capture-hand-qa.mjs` selects Cyrene automatically.

The [original mannequin](https://github.com/shlomorsh/desk-break/blob/8d475aa476b2c0e9ec6d09d8558faf17161e19ef/library/mannequin.glb) by Shlomy Reshef is stored under [public/models/mannequin](public/models/mannequin/) with its [MIT license](public/models/mannequin/LICENSE.txt). The viewer fits and recolors its meshes locally in [Mannequin.ts](src/engine/Mannequin.ts).

## Dev lab for Codex and local debugging

Run `npm.cmd run dev` and open [Dev lab](http://localhost:5173/dev). This development-only page uses the studio's PMX viewer. The [Stage 5 fixtures](tests/helpers/movement-fixtures.mjs) and Manual JSON run locally without signing in or calling OpenAI. Loading a fixture replaces the current draft, so save any work you want to keep first.

1. Under **Inspect**, choose **Test motion**. Compare the start of the wave in [natural4 at frame 72](http://localhost:5173/dev?fixture=natural4&frame=72&hz=30&model=mannequin) and [natural6 at frame 108](http://localhost:5173/dev?fixture=natural6&frame=108&hz=30&model=cyrene). Both are 60% through the turn, step and wave sequence. For custom input, open **Composer → Manual JSON**, apply a plan, then return to **Inspect**.
2. Choose **Hands**, **Feet**, **Body** or a single PMX bone. Enter a frame and press Enter. **Pin baseline**, then use **Next frame** or **Previous frame**. X/Y/Z are world coordinates with the floor at Y = −10. **Δ pos** measures straight-line distance from the pin in model units. **Δ °** measures the change in local bone rotation.
3. **Pose JSON** downloads the inspected bones, local XYZW quaternions and any pinned comparison. **Frame PNG** captures the viewer canvas. **Copy fixture link** saves the fixture, frame, sample rate and model in a URL. The camera, pin and custom JSON stay out of the link.

For a repeatable browser check, open the `natural4` link above and wait for the fixture to load. Run this in the browser console or inside Playwright's `page.evaluate` callback. No imports are needed.

```js
const lab = window.__mmdLab;
const bones = ["左手首", "右足首D"];
const start = lab.seek(72, 30, bones);
const next = lab.seek(73, 30, bones);
console.log(start, next);
```

`listBones()` returns available PMX names. `sample(bones)` reads the current pose. `seek(frame, hz, bones)` pauses, solves and returns the pose at frame ÷ Hz, clamped to the clip. The API defaults to 30 Hz, so pass the rate explicitly when matching a different UI setting. Sampling at 120 or 180 Hz does not run secondary physics. Use the separate bake and render workflow for hair, clothing and accessories.

## API

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PATCH /api/auth/profile`
- `GET /api/plans`, `GET /api/plans/:id`, `POST /api/plans`, `PUT /api/plans/:id`, `DELETE /api/plans/:id`
- `POST /api/generate/motion`, `POST /api/generate/plan`

Authentication uses an HTTP-only session cookie. Passwords are salted and hashed with scrypt. Plan writes are validated, and every plan query is scoped to its owner. The `Store` interface in `server/src/types.ts` is the boundary for adding a PostgreSQL implementation later; the HTTP API need not change.

## Checks

```bash
npm run check:server
npm run test:server
npm run test:motion
npm run build
```

With Playwright and Chrome available, run `node --import tsx tests/studio-ui.mjs` and `node --import tsx tests/dev-lab.mjs` from the repository root. Both use a temporary in-memory account store and write browser evidence to `test-results/ui/`. To intentionally regenerate the library artwork from the mannequin, run `node --import tsx tests/starter-previews.mjs`.
