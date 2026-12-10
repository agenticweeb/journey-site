# journey-site

Static showcase for an open AI learning journey: RTL repair → task authorship →
rubric engineering → agents. No framework, no build step, no backend, no trackers.

## Pages

- `index.html` — journey timeline, verified numbers, build tracks, certificate spine
- `rubric.html` + `js/rubric.js` — **Rubric Lab**: deterministic weighted rubric scorer.
  All UART fixture outcomes embedded in the engine were verified by running `checks.py`
  on real simulations (Icarus 13.0): gold 1.00, starter 0.20, naive_a 0.20, naive_b 0.80,
  naive_c 0.80, separation 0.20.

## Deploy to Cloudflare Pages

Dashboard route:

1. Push this folder to a GitHub repo (e.g. `journey-site`).
2. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git.
3. Pick the repo. Production branch `main`.
4. **Build command: leave empty.** Build output directory: `/`.
5. Save and Deploy → live at `<project>.pages.dev`. Every push to `main` redeploys.

CLI route (equivalent):

```bash
npx wrangler pages deploy . --project-name=journey-site
```

## Test the engine outside the browser

```bash
node scripts/test.js   # (copy js/rubric.js next to it) — asserts verified scores
```
