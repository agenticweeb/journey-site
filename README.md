# journey.lab

Static instrument panel for an open learning journey: RTL repair → task authorship →
rubric engineering → agents. No framework, no build step, no backend, no trackers,
**no API keys anywhere in the code**.

## Pages

- `index.html` — the ledger: every claim links to its evidence
- `verifier.html` — reads a `scorecard.json` produced by the evidence harness, renders
  the full audit (hash, toolchain, check vectors, raw log), cross-checks published
  designs by content hash. Shipped example: `examples/scorecard-naive-b.json` (a real run).
- `timeline.html` — the 868-cycle frame, animated: gold grid vs the cpb=870 trap grid,
  the tester window (8246–8250) magnified ×~50, the starter's 8680-cycle error metronome.
  A computed visualization over the fixture constants; measured values quoted from the
  real Icarus 13.0 run of 2026-12-10 (gold `DEADLINE 8248/8248`, naive_b `8268/8266`).
- `lab.html` — BYO-key LLM rubric scorer. **The site ships zero keys.** Each tester picks
  a provider preset (OpenAI / OpenRouter / Groq / Ollama local), pastes their own key,
  and it lives in `localStorage` on their machine, sent only to the base URL they chose.
  Model pre-annotates with quoted evidence, human adjudicates, agreement is measured,
  full audit exports. The `demo response` button works with no key at all
  (pre-recorded, clearly labeled, no network).

## File manifest — what every file is

| file | what it is | deploy? |
|---|---|---|
| `index.html` | ledger page | yes |
| `verifier.html` | scorecard audit page | yes |
| `timeline.html` | animated frame instrument | yes |
| `lab.html` | BYO-key grading lab | yes |
| `css/style.css` | single stylesheet, Oscilloscope design system | yes |
| `js/engine.js` | scoring engine + verified matrix data (shared) | yes |
| `js/verifier.js` | verifier page logic | yes |
| `js/timeline.js` | grid math + canvas animation | yes |
| `js/lab.js` | key-lab logic (key never leaves the browser) | yes |
| `examples/scorecard-naive-b.json` + `.log` | real run example for the audit view | yes |
| `lab/uart-verify-lab.zip` | the downloadable evidence harness bundle (linked from verifier.html) | yes |
| `README.md` | this file | optional |

That is the whole site. There is nothing else to build or generate.

## Not part of the site

- `uart_lab.zip` (task package: PROMPT/STEPS/context for the platform) — **do not deploy it**;
  it belongs to the course task flow, not the website.
- The unit tests live in the repo (`scripts/test_v2.js`), not in the deploy output —
  though shipping them is harmless if you prefer.

## Run the tests (optional, local)

```bash
node scripts/test_v2.js   # 67 asserts: engine + verifier parser + lab parser + timeline grid
```

## Evidence harness (also in `lab/uart-verify-lab.zip`)

```bash
bash verify.sh --design path/to/your_design.v   # score a candidate + reproduce matrix
bash verify.sh --matrix-only                    # matrix only
```

Emits `scorecard.json` (schema `uart-verify-scorecard@1`) + `scorecard.log`.
`verify.py` imports `checks.py` directly — one scoring code path, no duplication.

## Deploy to Cloudflare Pages (full update, from zero)

### Option A — dashboard (recommended)

1. Put the site files in a Git repo, **flat at the repo root** (or in a `site/`
   subfolder — if so, set the output dir to `site` in step 3):
   ```
   your-repo/
     index.html
     verifier.html
     timeline.html
     lab.html
     css/style.css
     js/engine.js  js/verifier.js  js/timeline.js  js/lab.js
     examples/scorecard-naive-b.json  examples/scorecard-naive-b.log
     lab/uart-verify-lab.zip
   ```
   If the repo already holds other things (journal, task files), keep the site in a
   `site/` folder and point the build output at it. Do **not** commit any key.
2. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** →
   pick the repo.
3. Build settings: **Framework preset = None**, **Build command = (empty)**,
   **Build output directory = `/`** (or `site` if that is your subfolder) → **Save and Deploy**.
4. Every `git push` to the connected branch redeploys automatically. To update the
   live site later: replace the changed files, commit, push. That's it.

### Option B — direct upload / CLI (no Git)

```bash
cd journey-site                 # the folder that contains index.html
npx wrangler login
npx wrangler pages deploy . --project-name=journey-lab
```

Re-run the same command after any edit to publish a new version.

### After deploying — test the Key Lab the way a stranger would

1. Open `https://<your-pages-domain>/lab.html`
2. Provider preset → OpenRouter (has `:free` models) or OpenAI / Groq
3. Paste **your own** key → *save settings* → the dot next to the status line turns green
4. Press **grade with model** → the model pre-annotates → you adjudicate →
   agreement + export. The key never appears in any file, repo, or URL — only in
   your browser's localStorage, sent only to the endpoint you picked.
   No key? The **demo response** button exercises the whole adjudication UI offline.

## Roadmap

- In-browser Verilog: Yosys/WASM simulation so the run step moves into the browser
- Key Lab: streaming, multi-model comparison, saved audit history
- Certificate spine: freeCodeCamp ML, Kaggle, Google Skills, HackerRank — queued, honest
