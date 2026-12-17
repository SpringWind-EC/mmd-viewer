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

The development viewer opens in **Manual JSON** mode. Write motion programs locally and paste them there. This path needs no account or API key. Tests use local inputs and mocked responses.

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

## Inspecting poses

In `npm.cmd run dev`, open **/MMD**. The mannequin shows the character's right joints in orange and left joints in cyan. The dark mark indicates the front of the head. Use the floor grid to spot sliding and **Hide controls** to clear the stage. Switch between **Mannequin** and **Cyrene** at the upper right without restarting playback. Production still uses Cyrene.

The mannequin shares Cyrene's PMX skeleton, including its solved leg joints. Keep `public/models/cyrene.pmx` available. Use Cyrene for individual fingers, actual shoe contact and costume clearance. The mannequin has simplified hands and feet. `tests/capture-motion-video.mjs` uses the mannequin by default. Set `MOTION_VIDEO_MODEL=cyrene` for a character comparison. `tests/capture-hand-qa.mjs` selects Cyrene automatically.

The [original mannequin](https://github.com/shlomorsh/desk-break/blob/8d475aa476b2c0e9ec6d09d8558faf17161e19ef/library/mannequin.glb) by Shlomy Reshef is stored under [public/models/mannequin](public/models/mannequin/) with its [MIT license](public/models/mannequin/LICENSE.txt). The viewer fits and recolors its meshes locally in [Mannequin.ts](src/engine/Mannequin.ts).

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
