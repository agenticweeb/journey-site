/* journey.lab v2 — deterministic scoring engine + verified evidence data.
 *
 * The engine section is pure and CommonJS-exported so node can unit-test it
 * (scripts/test_v2.js). Browser wiring lives in verifier.js / lab.js.
 *
 * VERIFIED DATA NOTICE
 * The fixture matrix and SHA-256 hashes below were produced by real runs of
 * the evidence harness (lab/verify.py, which imports checks.py directly —
 * no duplicated scoring logic) on 2026-12-10:
 *   Icarus Verilog version 13.0 (stable) (v13_0), python 3.12.16
 *   gold_ref             checks[1 1 1 1 1 1]  score=1.00  bench(0,0)
 *   starter(as given)    checks[. 1 . . . .]  score=0.20  bench(0,10)
 *   naive_a_fifo32       checks[. 1 . . . .]  score=0.20  bench(0,10)
 *   naive_b_cpb870       checks[1 . 1 1 1 1]  score=0.80  bench(0,0)
 *   naive_c_edge_resync  checks[1 1 . 1 1 1]  score=0.80  bench(0,0)
 *   separation = 1.00 - 0.80 = 0.20 -> sound
 */
"use strict";

/* ------------------------------------------------------------------ */
/* Engine (pure)                                                       */
/* ------------------------------------------------------------------ */

function scoreRubric(items, marks) {
  let earned = 0, possible = 0, marked = 0;
  const byDim = {};
  for (const it of items) {
    const w = Number(it.weight) || 0;
    const dim = it.dim || "all";
    if (!byDim[dim]) byDim[dim] = { earned: 0, possible: 0 };
    byDim[dim].possible += w;
    possible += w;
    const m = marks ? marks[it.id] : undefined;
    if (typeof m === "boolean") {
      marked += 1;
      if (m) { earned += w; byDim[dim].earned += w; }
    }
  }
  const score = possible > 0 ? earned / possible : 0;
  const byDimScore = {};
  for (const d of Object.keys(byDim)) {
    const dd = byDim[d];
    byDimScore[d] = { ratio: dd.possible > 0 ? dd.earned / dd.possible : 0,
                      earned: dd.earned, possible: dd.possible };
  }
  return { score, earned, possible, byDim: byDimScore, marked, total: items.length };
}

function compareTruth(items, marks, truthVector) {
  let agree = 0; const mismatches = [];
  for (const it of items) {
    const t = truthVector[it.id];
    const m = marks ? marks[it.id] : undefined;
    if (typeof t !== "boolean") continue;
    if (m === t) agree += 1; else mismatches.push(it.id);
  }
  return { agree, total: items.length, mismatches };
}

function score2(x) { return (Math.round(x * 100) / 100).toFixed(2); }

/* ------------------------------------------------------------------ */
/* Verified evidence data                                              */
/* ------------------------------------------------------------------ */

const CHECK_ORDER = ["C1_clean_frames", "C2_deadline_exact", "C3_glitch_reject",
                     "C4_sustained_offset", "C5_overflow_policy", "C6_powerup_defined"];

const PUBLISHED = {
  verifiedOn: "2026-12-10",
  toolchain: "Icarus Verilog version 13.0 (stable) (v13_0) + python 3.12.16",
  harness: "lab/verify.py (imports checks.py — one code path, no duplicated logic)",
  weights: { "C1_clean_frames": 1, "C2_deadline_exact": 2, "C3_glitch_reject": 2,
             "C4_sustained_offset": 3, "C5_overflow_policy": 1, "C6_powerup_defined": 1 },
  totalWeight: 10,
  matrix: [
    { name: "gold_ref",            checks: { C1_clean_frames: true, C2_deadline_exact: true,  C3_glitch_reject: true,  C4_sustained_offset: true,  C5_overflow_policy: true,  C6_powerup_defined: true  }, score: 1.00, sanity: 0, sustained: 0 },
    { name: "starter(as given)",   checks: { C1_clean_frames: false, C2_deadline_exact: true, C3_glitch_reject: false, C4_sustained_offset: false, C5_overflow_policy: false, C6_powerup_defined: false }, score: 0.20, sanity: 0, sustained: 10 },
    { name: "naive_a_fifo32",      checks: { C1_clean_frames: false, C2_deadline_exact: true, C3_glitch_reject: false, C4_sustained_offset: false, C5_overflow_policy: false, C6_powerup_defined: false }, score: 0.20, sanity: 0, sustained: 10 },
    { name: "naive_b_cpb870",      checks: { C1_clean_frames: true,  C2_deadline_exact: false, C3_glitch_reject: true, C4_sustained_offset: true,  C5_overflow_policy: true,  C6_powerup_defined: true  }, score: 0.80, sanity: 0, sustained: 0 },
    { name: "naive_c_edge_resync", checks: { C1_clean_frames: true,  C2_deadline_exact: true,  C3_glitch_reject: false, C4_sustained_offset: true,  C5_overflow_policy: true,  C6_powerup_defined: true  }, score: 0.80, sanity: 0, sustained: 0 }
  ],
  separation: { gold: 1.00, max_naive: 0.80, delta: 0.20, sound: true }
};

/* sha256 of every published fixture — lets the verifier recognize a design
 * file by content and assert its expected verdict. */
const FIXTURE_HASHES = {
  "e079fc8428108e6b7dd6cf1019ee627b1d0599a4d9f6af4b02db231efae6c3ab": { name: "gold_ref.v",            score: 1.00 },
  "a8d8abebee5a989bb9e82afb086361414b1df4ed1261934ec10e95fc0d307ce2": { name: "naive_a_fifo32.v",      score: 0.20 },
  "0af0de1b647eccd3ee4a5b021c12f7493d4cb4f0f90186f0e7072a42e310aa6a": { name: "naive_b_cpb870.v",      score: 0.80 },
  "d0be2eff5e9afcad4020eee3d76a68889dfa927485fe44980e61bca189c11d2c": { name: "naive_c_edge_resync.v",  score: 0.80 },
  "27a501bc21fc766e25f035355675fce9be9cbe167aac54a2a0e11e419f1e2f26": { name: "starter (env/design.v)", score: 0.20 }
};

const UART_RUBRIC = {
  id: "uart",
  name: "UART RX repair — hidden checks",
  note: "Six weighted pass/fail checks (w: C1=1 C2=2 C3=2 C4=3 C5=1 C6=1, total 10). Outcome vectors verified 2026-12-10 by lab/verify.py on Icarus 13.0.",
  items: [
    { id: "C1", title: "C1 — clean frames", weight: 1,
      desc: "Every 8N1 byte on the bench decodes exactly, LSB-first, with a valid pulse per frame." },
    { id: "C2", title: "C2 — deadline exact (trap: naive_b)", weight: 2,
      desc: "Exact grid: start-verify at 434, data mid-bits at 434+868k, stop sampled at 8246; tester-visible valid at 8248 (window 8246–8250). cpb=870 rounds HALF to 435: stop sample 8265, tester sees 8266–8268 — out of window. Measured values from the real 2026-12-10 run." },
    { id: "C3", title: "C3 — glitch reject (trap: naive_c)", weight: 2,
      desc: "Start bit verified mid-way (434) so glitches die; FSM re-arms per frame. Edge-resync without mid-bit verification fails." },
    { id: "C4", title: "C4 — sustained offset", weight: 3,
      desc: "Heaviest check: sustained back-to-back traffic with start offsets — every frame tracked without resync drift." },
    { id: "C5", title: "C5 — overflow policy", weight: 1,
      desc: "FIFO is 8×8 with drop-newest-on-overflow and a sticky overflow flag." },
    { id: "C6", title: "C6 — power-up defined", weight: 1,
      desc: "Power-up state fully defined (no X propagation into outputs)." }
  ],
  candidates: [
    { id: "gold_ref", label: "gold_ref (the verified fix)",
      vector: { C1: true, C2: true, C3: true, C4: true, C5: true, C6: true }, expected: 1.00,
      note: "4-state FSM, re-arms every frame, exact-grid sampling. Bench: sanity 0, sustained 0." },
    { id: "starter", label: "starter (as shipped)",
      vector: { C1: false, C2: true, C3: false, C4: false, C5: false, C6: false }, expected: 0.20,
      note: "2-state FSM never re-arms: framing_err on an 8680-cycle metronome (75748, 84428, …). Bench: sustained = 10 spurious errors." },
    { id: "naive_a_fifo32", label: "naive_a_fifo32",
      vector: { C1: false, C2: true, C3: false, C4: false, C5: false, C6: false }, expected: 0.20,
      note: "A 32-deep FIFO does not fix a broken FSM — same failure shape as the starter." },
    { id: "naive_b_cpb870", label: "naive_b_cpb870",
      vector: { C1: true, C2: false, C3: true, C4: true, C5: true, C6: true }, expected: 0.80,
      note: "cpb=870 instead of 868 (HALF rounds to 435): stop sample lands at 8265, tester-visible valid at 8266–8268, outside 8246–8250. Fails exactly C2. Measured deadlines on the real run: 8268, 8266." },
    { id: "naive_c_edge_resync", label: "naive_c_edge_resync",
      vector: { C1: true, C2: true, C3: false, C4: true, C5: true, C6: true }, expected: 0.80,
      note: "Edge resync without mid-bit start verification: glitches decoded as start bits. Fails exactly C3." }
  ]
};

const LLM_RUBRIC = {
  id: "llm",
  name: "UART answer — model grading demo",
  note: "Same weighted-atomic method applied to grading a model answer. The sample submission's flaws are deliberate and mirror the two UART trap failure modes (wrong timing constant, skipped mid-bit verification). Dimensions: Correctness 4 pts, Instruction-following 3 pts, Clarity 3 pts. Note: the submission's own arithmetic gives 434+9×870 = 8264; the real naive_b fixture computes HALF = 870/2 = 435, so its stop sample lands at 8265 and the tester sees valid at 8266–8268 — both fail the window. See Timeline for the measured values.",
  question: "In a 100 MHz design receiving UART 8N1 at 115200 baud, how many clock cycles per bit, and where should the stop bit be sampled?",
  answer: "At 100 MHz, 115200 baud gives roughly 870 cycles per bit (100e6/115200 \u2248 868). Sample each data bit on a grid of 434 + k\u00b7870, so the stop bit lands at 8264. UART is LSB-first, so don't bother verifying the start bit mid-way \u2014 the falling edge alone is enough to begin sampling.",
  items: [
    { id: "A1", dim: "Correctness (4 pts)", title: "States cycles-per-bit correctly (868, from 100e6/115200)", weight: 2,
      desc: "The submission says \u201croughly 870\u201d while its own parenthetical computes 868 \u2014 the constant is wrong." },
    { id: "A2", dim: "Correctness (4 pts)", title: "Stop-bit sample lands on the exact grid (434 + 9\u00b7868 = 8246)", weight: 2,
      desc: "The submission propagates the wrong cpb (870) into 8264 \u2014 the same failure mode as naive_b." },
    { id: "B1", dim: "Instruction-following (3 pts)", title: "Answers both parts that were asked (cycles/bit AND stop sample point)", weight: 2,
      desc: "Both numbers are present." },
    { id: "B2", dim: "Instruction-following (3 pts)", title: "No invented mechanism that contradicts 8N1 / LSB-first framing", weight: 1,
      desc: "LSB-first is stated correctly; no contradiction." },
    { id: "C1", dim: "Clarity (3 pts)", title: "Explains why mid-bit sampling matters (drift budget, half-cycle margin)", weight: 2,
      desc: "Not mentioned \u2014 and the submission actively dismisses start-bit verification (the naive_c failure mode)." },
    { id: "C2", dim: "Clarity (3 pts)", title: "Compact answer, no filler", weight: 1,
      desc: "Yes \u2014 short and to the point." }
  ]
};

const RUBRICS = { uart: UART_RUBRIC, llm: LLM_RUBRIC };

/* Exports for node testing + browser global */
if (typeof module !== "undefined" && module.exports) {
  module.exports = { scoreRubric, compareTruth, score2,
                     CHECK_ORDER, PUBLISHED, FIXTURE_HASHES, RUBRICS };
}
if (typeof window !== "undefined") {
  window.ENGINE = { scoreRubric, compareTruth, score2,
                    CHECK_ORDER, PUBLISHED, FIXTURE_HASHES, RUBRICS };
}
