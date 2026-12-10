/* Rubric Lab — deterministic weighted rubric scoring engine.
 * No backend, no frameworks. The engine (top of file) is a pure module
 * so it can be unit-tested outside the browser (node scripts/test.js).
 *
 * All UART fixture outcomes embedded below were re-verified by running
 * checks.py against real simulations on 2026-12-10 (Icarus 13.0, -g2012):
 *   gold_ref            checks[1 1 1 1 1 1]  score=1.00
 *   starter(as given)   checks[. 1 . . . .]  score=0.20
 *   naive_a_fifo32      checks[. 1 . . . .]  score=0.20
 *   naive_b_cpb870      checks[1 . 1 1 1 1]  score=0.80
 *   naive_c_edge_resync checks[1 1 . 1 1 1]  score=0.80
 *   separation = 1.00 - 0.80 = 0.20 -> sound
 * Weights (from checks.py): C1=1 C2=2 C3=2 C4=3 C5=1 C6=1, total 10.
 */
"use strict";

/* ------------------------------------------------------------------ */
/* Engine (pure)                                                       */
/* ------------------------------------------------------------------ */

/**
 * Score a flat rubric (items with weights) against a marks object.
 * @param {Array}  items  [{id, title, weight, dim?, desc?}, ...]
 * @param {Object} marks  {itemId: true|false}  (missing = unmarked)
 * @returns {{score: number, earned: number, possible: number,
 *            byDim: Object<string,{earned,possible}>, marked: number,
 *            total: number}}
 */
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
  // Unmarked items contribute 0 but still count toward "possible".
  // The UI tracks marked count so partial scoring is visible, never hidden.
  const score = possible > 0 ? earned / possible : 0;
  const byDimScore = {};
  for (const d of Object.keys(byDim)) {
    byDimScore[d] = byDim[d].possible > 0
      ? byDim[d].earned / byDim[d].possible
      : 0;
    byDimScore[d] = { ratio: byDimScore[d], ...byDim[d] };
  }
  return { score, earned, possible, byDim: byDimScore, marked, total: items.length };
}

/**
 * Compare a scorer's marks against a verified ground-truth vector.
 * @returns {{agree: number, total: number, mismatches: Array, scoreMatch: boolean|null}}
 */
function compareTruth(items, marks, truthVector) {
  let agree = 0; const mismatches = [];
  let scoredTruth = true;
  for (const it of items) {
    const t = truthVector[it.id];
    const m = marks ? marks[it.id] : undefined;
    if (typeof t !== "boolean") { scoredTruth = false; continue; }
    if (m === t) agree += 1;
    else mismatches.push(it.id);
  }
  return { agree, total: items.length, mismatches, scoreMatch: null };
}

/** Round to 2 decimals, fixed string. */
function pct(x) { return (Math.round(x * 1000) / 10).toFixed(1) + "%"; }
function score2(x) { return (Math.round(x * 100) / 100).toFixed(2); }

/* ------------------------------------------------------------------ */
/* Verified data                                                       */
/* ------------------------------------------------------------------ */

const UART_RUBRIC = {
  id: "uart",
  name: "UART RX repair — hidden checks (verified matrix)",
  note: "Six weighted pass/fail checks from the grading harness. Weights: C1=1, C2=2, C3=2, C4=3, C5=1, C6=1 (total 10). Outcome vectors re-verified 2026-12-10 with checks.py on Icarus 13.0.",
  items: [
    { id: "C1", title: "C1 — clean frames", weight: 1,
      desc: "Every 8N1 byte on the bench decodes exactly, LSB-first, with a valid pulse per frame." },
    { id: "C2", title: "C2 — deadline exact (trap: naive_b)", weight: 2,
      desc: "Sampling grid is exact: start-verify at 434, data mid-bits at 434+868k, stop sampled at 8246 (tester window 8248±2). cpb=870 pushes stop to 8264 — out of window." },
    { id: "C3", title: "C3 — glitch reject (trap: naive_c)", weight: 2,
      desc: "Start bit is verified mid-way (at 434) so glitches die; the FSM re-arms per frame. Edge-resync without mid-bit verification fails." },
    { id: "C4", title: "C4 — sustained offset", weight: 3,
      desc: "Heaviest check: sustained back-to-back traffic with start offsets — receiver must track every frame without resync drift." },
    { id: "C5", title: "C5 — overflow policy", weight: 1,
      desc: "FIFO is 8×8 with drop-newest-on-overflow and a sticky overflow flag." },
    { id: "C6", title: "C6 — power-up defined", weight: 1,
      desc: "Power-up state is fully defined (no X propagation into outputs)." }
  ],
  candidates: [
    { id: "gold_ref", label: "gold_ref (the verified fix)",
      vector: { C1: true, C2: true, C3: true, C4: true, C5: true, C6: true },
      expected: 1.00,
      note: "4-state FSM, re-arms every frame, exact-grid sampling. Bench: sanity 0, sustained 0." },
    { id: "starter", label: "starter (as shipped)",
      vector: { C1: false, C2: true, C3: false, C4: false, C5: false, C6: false },
      expected: 0.20,
      note: "2-state FSM never re-arms: framing_err pulses on an 8680-cycle metronome (75748, 84428, …). Bench: sustained = 10 spurious errors." },
    { id: "naive_a_fifo32", label: "naive_a_fifo32",
      vector: { C1: false, C2: true, C3: false, C4: false, C5: false, C6: false },
      expected: 0.20,
      note: "Bigger FIFO (32-deep) does not fix a broken FSM — same failure shape as the starter." },
    { id: "naive_b_cpb870", label: "naive_b_cpb870",
      vector: { C1: true, C2: false, C3: true, C4: true, C5: true, C6: true },
      expected: 0.80,
      note: "Uses cpb=870 instead of 868: the grid drifts, stop lands at 8264 (outside 8248±2). Fails exactly C2." },
    { id: "naive_c_edge_resync", label: "naive_c_edge_resync",
      vector: { C1: true, C2: true, C3: false, C4: true, C5: true, C6: true },
      expected: 0.80,
      note: "Resyncs on every edge without mid-bit start verification: glitches get decoded as start bits. Fails exactly C3." }
  ],
  matrix: {
    header: ["candidate", "C1", "C2", "C3", "C4", "C5", "C6", "score"],
    rows: [
      ["gold_ref", "1", "1", "1", "1", "1", "1", "1.00"],
      ["starter", ".", "1", ".", ".", ".", ".", "0.20"],
      ["naive_a_fifo32", ".", "1", ".", ".", ".", ".", "0.20"],
      ["naive_b_cpb870", "1", ".", "1", "1", "1", "1", "0.80"],
      ["naive_c_edge_resync", "1", "1", ".", "1", "1", "1", "0.80"]
    ],
    note: "separation = gold 1.00 − max(naive) 0.80 = 0.20 → sound. Printed by checks.py."
  }
};

const LLM_RUBRIC = {
  id: "llm",
  name: "LLM answer grading — mini rubric (methodology transfer)",
  note: "Same weighted-atomic method applied to grading a model answer. The sample answer's flaws are deliberate and mirror the two UART trap failure modes (wrong timing constant, skipped mid-bit verification). Dimensions: Correctness 4 pts, Instruction-following 3 pts, Clarity 3 pts — same 10-point shape as the UART rubric.",
  question: "Q: In a 100 MHz design receiving UART 8N1 at 115200 baud, how many clock cycles per bit, and where should the stop bit be sampled?",
  answer: "A: At 100 MHz, 115200 baud gives roughly 870 cycles per bit (100e6/115200 ≈ 868). Sample each data bit on a grid of 434 + k·870, so the stop bit lands at 8264. UART is LSB-first, so don't bother verifying the start bit mid-way — the falling edge alone is enough to begin sampling.",
  items: [
    { id: "A1", dim: "Correctness (4 pts)", title: "States cycles-per-bit correctly (868, from 100e6/115200)", weight: 2,
      desc: "The answer says “roughly 870” while its own parenthetical computes 868 — the constant is wrong." },
    { id: "A2", dim: "Correctness (4 pts)", title: "Stop-bit sample lands on the exact grid (434 + 9·868 = 8246)", weight: 2,
      desc: "The answer propagates the wrong cpb (870) into 8264 — the same failure mode as naive_b." },
    { id: "B1", dim: "Instruction-following (3 pts)", title: "Answers both parts that were asked (cycles/bit AND stop sample point)", weight: 2,
      desc: "Both numbers are present." },
    { id: "B2", dim: "Instruction-following (3 pts)", title: "No invented mechanism that contradicts 8N1 / LSB-first framing", weight: 1,
      desc: "LSB-first is stated correctly; no contradiction." },
    { id: "C1", dim: "Clarity (3 pts)", title: "Explains why mid-bit sampling matters (drift budget, half-cycle margin)", weight: 2,
      desc: "Not mentioned — and the answer actively dismisses start-bit verification (the naive_c failure mode)." },
    { id: "C2", dim: "Clarity (3 pts)", title: "Compact answer, no filler", weight: 1,
      desc: "Yes — short and to the point." }
  ],
  candidates: []
};

const RUBRICS = { uart: UART_RUBRIC, llm: LLM_RUBRIC };

/* ------------------------------------------------------------------ */
/* Exports for node testing                                            */
/* ------------------------------------------------------------------ */
if (typeof module !== "undefined" && module.exports) {
  module.exports = { scoreRubric, compareTruth, pct, score2, RUBRICS };
}

/* ------------------------------------------------------------------ */
/* Browser wiring                                                      */
/* ------------------------------------------------------------------ */
if (typeof document !== "undefined") {
  const $ = (sel) => document.querySelector(sel);
  const state = {
    rubricId: "uart",
    candidateId: null,     // null = scoring freely (no known candidate)
    marks: {}              // itemId -> true/false
  };

  const itemsOf = () => RUBRICS[state.rubricId].items;
  const candidate = () => {
    if (state.rubricId !== "uart" || !state.candidateId) return null;
    return UART_RUBRIC.candidates.find(c => c.id === state.candidateId) || null;
  };

  function renderControls() {
    const isUart = state.rubricId === "uart";
    $("#candWrap").style.display = isUart ? "" : "none";
    const sel = $("#candidate");
    sel.innerHTML = '<option value="">— free scoring (no candidate) —</option>' +
      UART_RUBRIC.candidates.map(c =>
        `<option value="${c.id}"${c.id === state.candidateId ? " selected" : ""}>${c.label}</option>`).join("");
  }

  function renderItems() {
    const r = RUBRICS[state.rubricId];
    $("#rubricName").textContent = r.name;
    $("#rubricNote").textContent = r.note;
    const box = $("#items");
    box.innerHTML = "";
    r.items.forEach(it => {
      const div = document.createElement("div");
      div.className = "item";
      const m = state.marks[it.id];
      div.innerHTML = `
        <div class="head">
          <span class="cid">${it.id}</span>
          <span class="ttl">${it.title}</span>
          <span class="wt">w ${it.weight}</span>
        </div>
        <div class="desc">${it.desc}</div>
        <div class="marks">
          <button class="pass${m === true ? " on" : ""}" data-id="${it.id}" data-v="1">PASS</button>
          <button class="fail${m === false ? " on" : ""}" data-id="${it.id}" data-v="0">FAIL</button>
        </div>`;
      box.appendChild(div);
    });
    box.querySelectorAll(".marks button").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.id, v = btn.dataset.v === "1";
        state.marks[id] = v;
        renderItems();
        renderScore();
      });
    });
  }

  function renderSample() {
    const r = RUBRICS[state.rubricId];
    const wrapEl = $("#sampleWrap");
    if (!r.question) { wrapEl.style.display = "none"; return; }
    wrapEl.style.display = "";
    $("#sampleQ").textContent = r.question;
    $("#sampleA").textContent = r.answer;
  }

  function renderScore() {
    const res = scoreRubric(itemsOf(), state.marks);
    $("#bigScore").textContent = score2(res.score);
    $("#pts").textContent = `${res.earned} / ${res.possible} weighted points · ${res.marked}/${res.total} items marked`;
    $("#bar").style.width = (res.score * 100) + "%";
    const dims = $("#dims");
    const keys = Object.keys(res.byDim);
    if (keys.length <= 1 && keys[0] === "all") {
      dims.innerHTML = "";
    } else {
      dims.innerHTML = keys.map(k => {
        const d = res.byDim[k];
        return `<div class="dimrow">
          <div class="nm"><b>${k}</b><span class="mono">${d.earned}/${d.possible} · ${score2(d.ratio)}</span></div>
          <div class="bar"><div style="width:${d.ratio * 100}%"></div></div>
        </div>`;
      }).join("");
    }
    renderVerdict(res);
  }

  function renderVerdict(res) {
    const v = $("#verdict");
    const c = candidate();
    if (!c) {
      v.className = "verdict";
      v.textContent = state.rubricId === "uart"
        ? "Free scoring — pick a candidate to compare against the verified ground truth, or mark all items yourself."
        : "Mark every item to grade the sample answer. All weights are yours to audit in the item list.";
      return;
    }
    const cmp = compareTruth(itemsOf(), state.marks, c.vector);
    const markedAll = res.marked === res.total;
    const scoreMatch = markedAll && Math.abs(res.score - c.expected) < 1e-9;
    v.className = "verdict " + (cmp.mismatches.length === 0 && scoreMatch ? "ok" : "miss");
    v.innerHTML = markedAll
      ? `Candidate <span class="mono">${c.id}</span>: your score <span class="mono">${score2(res.score)}</span> · verified platform score <span class="mono">${c.expected.toFixed(2)}</span> · check agreement <span class="mono">${cmp.agree}/${cmp.total}</span>`
        + (scoreMatch && cmp.mismatches.length === 0
          ? "<br>Matches the verified simulation run."
          : `<br>Differs from the verified run. Expected vector: ${fmtVector(c.vector)}`)
      : `Candidate <span class="mono">${c.id}</span> selected. Verified expectation: score <span class="mono">${c.expected.toFixed(2)}</span>. Mark all ${cmp.total} checks to compare.`;
  }

  function fmtVector(vec) {
    return UART_RUBRIC.items.map(it => `${it.id}:${vec[it.id] ? 1 : 0}`).join(" ");
  }

  function renderMatrix() {
    const m = UART_RUBRIC.matrix;
    const t = $("#matrix");
    if (!t) return;
    t.innerHTML = `<tr>${m.header.map(h => `<th>${h}</th>`).join("")}</tr>` +
      m.rows.map(r => `<tr>${r.map((cell, i) =>
        `<td class="${i === 0 ? "" : (cell === "1" ? "ok" : cell === "." ? "no" : "mono")}${i === r.length - 1 ? " mono" : ""}">${cell}</td>`).join("")}</tr>`);
    $("#matrixNote").textContent = m.note + " Re-run live on 2026-12-10 (Icarus 13.0, checks.py).";
  }

  function setCandidate(id) {
    state.candidateId = id || null;
    state.marks = {};
    renderItems();
    renderScore();
    const c = candidate();
    $("#candNote").textContent = c ? c.note : "";
  }

  /* toolbar actions */
  function loadVerified() {
    const c = candidate();
    if (!c) { alert("Pick a UART candidate first (gold_ref, starter, or one of the naive variants)."); return; }
    state.marks = { ...c.vector };
    renderItems();
    renderScore();
  }

  function clearMarks() {
    state.marks = {};
    renderItems();
    renderScore();
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function exportJSON() {
    const res = scoreRubric(itemsOf(), state.marks);
    const c = candidate();
    const payload = {
      tool: "Rubric Lab",
      rubric: RUBRICS[state.rubricId].name,
      candidate: c ? c.id : "free-scoring",
      marks: state.marks,
      score: res.score,
      earned: res.earned,
      possible: res.possible,
      byDimension: res.byDim,
      verifiedExpected: c ? c.expected : null,
      verifiedOn: state.rubricId === "uart" ? "2026-12-10, checks.py, Icarus 13.0" : null
    };
    download("rubric-scorecard.json", JSON.stringify(payload, null, 2), "application/json");
  }

  function exportMarkdown() {
    const r = RUBRICS[state.rubricId];
    const res = scoreRubric(r.items, state.marks);
    const c = candidate();
    const lines = [];
    lines.push(`# Rubric scorecard — ${r.name}`);
    lines.push("");
    lines.push(`- Candidate: **${c ? c.id : "free scoring"}**`);
    lines.push(`- Score: **${score2(res.score)}** (${res.earned}/${res.possible} weighted points)`);
    if (c) lines.push(`- Verified platform score: **${c.expected.toFixed(2)}** (checks.py, Icarus 13.0)`);
    lines.push("");
    lines.push("| check | weight | mark |");
    lines.push("|---|---|---|");
    r.items.forEach(it => {
      const m = state.marks[it.id];
      lines.push(`| ${it.id} — ${it.title} | ${it.weight} | ${m === true ? "PASS" : m === false ? "FAIL" : "—"} |`);
    });
    if (c) {
      lines.push("");
      lines.push(`Verified outcome vector for ${c.id}: ${fmtVector(c.vector)}`);
    }
    download("rubric-scorecard.md", lines.join("\n"), "text/markdown");
  }

  /* wire up */
  document.addEventListener("DOMContentLoaded", () => {
    $("#rubric").addEventListener("change", (e) => {
      state.rubricId = e.target.value;
      state.candidateId = null;
      state.marks = {};
      renderControls();
      renderItems();
      renderSample();
      renderScore();
      $("#matrixWrap").style.display = state.rubricId === "uart" ? "" : "none";
    });
    $("#candidate").addEventListener("change", (e) => setCandidate(e.target.value));
    $("#loadVerified").addEventListener("click", loadVerified);
    $("#clearMarks").addEventListener("click", clearMarks);
    $("#exportJson").addEventListener("click", exportJSON);
    $("#exportMd").addEventListener("click", exportMarkdown);

    renderControls();
    renderSample();
    renderMatrix();
    renderItems();
    renderScore();
  });
}
