# Magic Doors: Public Repo + Website Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish the Magic Doors source to a public GitHub repo with no secrets or student data, and run the same app as a website (one link per class) on the Oracle Cloud Always Free server.

**Architecture:** The existing Node server (`server/index.js`) already serves the UI and API; the website is that server on Linux behind Caddy (automatic HTTPS on `<ip>.sslip.io`). Each request carries a class code (`/c/<code>` → `x-class` header) so one server hosts every class of one school. Models are not in git: a fetch script downloads them from Hugging Face; the AI keys file (`ai.pack`) is copied to the server separately, never committed.

**Tech Stack:** Node 22+ (ESM), Electron 33 (desktop only), Python 3.12 venv + Pronunciada (judge), Caddy 2, systemd, Ubuntu 24.04 ARM64 (Oracle A1, 2 OCPU / 12 GB), GitHub REST API.

**Spec:** the user's requests in this session — "create a repo … use that PAT … let it be public, do these yourself"; "have this as a website … free … people can just use the link"; hosting choice "Oracle Cloud free", scale "one school, a class at a time".

## Global Constraints

- Repo is **public**: it must contain no PAT, no AI keys (`ai.pack`, `llm.json`, `gsk_…`, `sk-or-v1-…`), no `.data/` (student names, recordings, reports), no `C:\Users\…\Desktop` paths.
- GitHub rejects files > 100 MB: `models/`, `dist/`, `node_modules/` never go in git.
- The PAT is read from the owner's local credentials file at push time, used only in memory / one command, never written to `.git/config`, the remote URL, or any file.
- Desktop .exe behaviour must not change: no `x-class` header → the laptop's current class, exactly as today.
- Website: HTTPS required (browsers block the microphone on plain HTTP).
- Server binds `127.0.0.1`; only Caddy listens on 80/443.
- Scale target: one school, ~30 students at once on 2 OCPU.

## Review Focus

1. **A secret slips into the public repo** (ai.pack, a key in a test/log/screenshot under `.cache/`) → a secret scan must fail the push. Test: Task 1 step "scan".
2. **Unknown class link** (`/c/typo`) → the page must say "class not found" with the class list, not silently show another class's words. Test: Task 2.
3. **A public visitor hammering `/api/speak` or `/api/assess`** (or very long text) → requests beyond the limit get HTTP 429, the server stays responsive for the class. Test: Task 3.
4. **Two teachers working on two classes at once** → each sees and edits only their own class (no cross-talk through the server's "current class"). Test: Task 2.
5. **Server reboot / service crash** → the site comes back by itself with all classes and reports kept. Test: Task 5 (reboot + smoke test).

---

### Task 1: Clean public repo on GitHub

**Files:**
- Create: `.gitignore`, `README.md`, `scripts/fetch-models.mjs`, `scripts/secret-scan.mjs`
- Test: `scripts/secret-scan.mjs` (it is the test)

**Interfaces:**
- Produces: `node scripts/fetch-models.mjs [modelsDir]` → downloads Kokoro-82M-v1.0-ONNX (fp32), whisper-base.en (q8), wav2vec2-lv-60-espeak (q8, optional `--classic`), Pronunciada ZIPA q4 into `models/` (same layout the app reads today). `node scripts/secret-scan.mjs` → exit 1 and list of offending files if any tracked file matches the secret patterns or is > 50 MB.

- [ ] **Step 1:** Write `.gitignore`: `node_modules/ models/ dist/ .data/ .cache/ scorer-dist/ scorer-build/ ai.pack llm.json *.log *.wav *.mdclass docs/private/`.
- [ ] **Step 2:** Write `scripts/secret-scan.mjs`: over `git ls-files`, fail on `/gsk_[A-Za-z0-9]{20,}/`, `/sk-or-v1-[0-9a-f]{20,}/`, `/gh[pousr]_[A-Za-z0-9]{20,}|github_pat_/`, any file named `ai.pack`/`llm.json`, any path under `.data/`, any file > 50 MB.
- [ ] **Step 3:** `git init`, `git add -A`, run `node scripts/secret-scan.mjs` → expected: `0 problems` (fix .gitignore until it is).
- [ ] **Step 4:** Write `scripts/fetch-models.mjs` (uses `@huggingface/transformers` cache layout via direct HTTPS downloads from `huggingface.co/<repo>/resolve/main/<file>`); verify into a temp dir: the four model folders exist with the same file names as `app/models/`.
- [ ] **Step 5:** Write `README.md`: what it is, run (`npm i`, `node scripts/fetch-models.mjs`, `node server/index.js`), build the .exe (`node scripts/build.mjs`, needs the Python venv), AI keys (`scripts/llm-keys.mjs` → `ai.pack`, never committed), website deploy (`deploy/`).
- [ ] **Step 6:** Commit `Initial public release of U&I Magic Doors`.
- [ ] **Step 7:** Create the public repo `uandi-magic-doors` via `POST https://api.github.com/user/repos` with the chosen PAT (Authorization header from memory), then `git push` using `git -c http.extraHeader="Authorization: Basic <base64(x-access-token:PAT)>" push https://github.com/<owner>/uandi-magic-doors.git main`. Verify: `git remote -v` shows no token; `GET /repos/<owner>/uandi-magic-doors` → `"private": false`.

### Task 2: Website mode — one link per class

**Files:**
- Modify: `server/store.js` (done: `code`, `classIdFor(code)`, `forClass(cid)`), `server/index.js` (done: per-request `S`, `/api/classes`, `/c/<code>` serves the app), `web/app.js`, `web/teacher.js`, `web/classes.js`
- Test: `scripts/test-web.mjs`

**Interfaces:**
- Consumes: `CLASS_CODE`, `IS_WEB`, `withClass(headers)` exported from `web/app.js`; `GET /api/classes → [{code, name}]`; `teacherState().classCode`; `createClass` / `importClass` results gain `code` of the new class.
- Produces: student URL `https://<host>/c/<code>`; teacher "Copy student link" per class.

- [ ] **Step 1: Write the failing test** `scripts/test-web.mjs` against a server on :5178 with two classes A and B: `GET /api/state` with `x-class: <A.code>` returns A's set and with `<B.code>` B's; saving a word set with `x-class: A` leaves B unchanged; `GET /c/<A.code>` returns `index.html`; `GET /api/state` with `x-class: nope` → 404 `{error:"No such class"}`.
- [ ] **Step 2:** Run it → fails on the unknown-class case (today it silently falls back).
- [ ] **Step 3:** In `server/index.js`: when an `x-class`/`?class` is given but unknown → 404 `No such class`. In `web/app.js` `showWelcome()`: if `IS_WEB && !CLASS_CODE` → class picker from `/api/classes` (one class → go straight to it); on a 404 for the link → "Class not found" + the picker. In `web/teacher.js`/`classes.js` (web only): switching class navigates to `/c/<code>?hub=classes`; new/imported class navigates to its code; each class row shows its link with a 📋 copy button. On load, `?hub=<tab>` reopens the hub on that tab (token from sessionStorage).
- [ ] **Step 4:** Run `node scripts/test-web.mjs` → all pass; `node scripts/test-classes.mjs` still passes; desktop smoke (`/api/state` with no header) unchanged.
- [ ] **Step 5:** Commit `Website mode: one link per class`.

### Task 3: Safe on the public internet

**Files:**
- Modify: `server/index.js`
- Test: `scripts/test-web.mjs` (extend)

**Interfaces:**
- Produces: `limit(key, perMinute) → boolean` (in-memory token bucket per client IP from `x-forwarded-for` set by Caddy).

- [ ] **Step 1: Failing test:** 70 rapid `GET /api/speak?text=hello` from one client → at least one HTTP 429; `GET /api/speak` with 400-char text → 400; `GET /api/status` still 200 during the burst.
- [ ] **Step 2:** Implement limits: `/api/speak` 60/min, `/api/assess` 40/min, `/api/teacher/login` 10/min per IP; speak text max 160 chars; teacher routes unchanged (token-gated).
- [ ] **Step 3:** Run tests → pass. Commit `Rate limits for the public website`.

### Task 4: Linux deployment bundle

**Files:**
- Create: `deploy/setup.sh`, `deploy/magic-doors.service`, `deploy/Caddyfile.template`, `deploy/push.sh`
- Test: `deploy/smoke.mjs` (reuses `scripts/test-built.mjs` checks over HTTPS)

**Interfaces:**
- Consumes: `fetch-models.mjs` (Task 1), `MAGICDOORS_PYTHON` env var (read by `server/pron.js`), `PORT`, `UANDI_DATA`.
- Produces: `deploy/push.sh <ip>` → uploads the repo snapshot + `ai.pack` over SSH (`~/.ssh/magicdoors_oracle`), runs `setup.sh` remotely; site at `https://<ip-with-dashes>.sslip.io`.

- [ ] **Step 1:** `setup.sh` (idempotent, Ubuntu 24.04 ARM64): apt `nodejs 22`, `python3.12-venv`, `caddy`, `ffmpeg`-free; `npm ci --omit=dev` (no electron); venv + `pip install pronunciada`; `node scripts/fetch-models.mjs /opt/magic-doors/models` (skip classic); Oracle iptables rules for 80/443 (`netfilter-persistent save`); write Caddyfile from template (`<host> { reverse_proxy 127.0.0.1:5178 }`); enable `magic-doors.service` (`Restart=always`, `Environment=PORT=5178 UANDI_DATA=/var/lib/magic-doors MAGICDOORS_PYTHON=/opt/magic-doors/py/bin/python`).
- [ ] **Step 2:** `push.sh`: `git archive HEAD` + `scp` + `scp ai.pack` + `ssh … sudo bash setup.sh <host>`.
- [ ] **Step 3:** `deploy/smoke.mjs <url>`: status ready + judge ready, word/twin/sentence checks, AI test, `/c/<code>` loads, HTTPS certificate valid.
- [ ] **Step 4:** Commit `Linux/Oracle deployment scripts`.

### Task 5: Deploy to Oracle and verify

**Interfaces:**
- Consumes: the server's public IP from the user; `deploy/push.sh`, `deploy/smoke.mjs`.

- [ ] **Step 1:** `ssh -i ~/.ssh/magicdoors_oracle ubuntu@<ip> uname -m` → `aarch64`.
- [ ] **Step 2:** `bash deploy/push.sh <ip>` → ends with `magic-doors.service active (running)` and Caddy certificate obtained.
- [ ] **Step 3:** `node deploy/smoke.mjs https://<ip-dashed>.sslip.io` → all ✅; open in a browser, allow mic, play one door.
- [ ] **Step 4:** `ssh … sudo reboot`, wait, rerun smoke → all ✅ and classes/reports still present.
- [ ] **Step 5:** Push the final commit to GitHub; give the user: site URL, per-class student links, teacher PIN reminder, how to update (`deploy/push.sh`).
