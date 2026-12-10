/* journey.lab v2 — verifier page logic.
 * Parses a scorecard.json produced by lab/verify.py, renders the audit report,
 * and cross-checks the design hash against the published fixture hashes.
 * Pure functions (parseScorecard, crossCheck) are exported for node tests.
 */
"use strict";

(function () {
  const ENG = (typeof module !== "undefined" && module.exports)
    ? require("./engine.js")
    : window.ENGINE;

  const SCHEMA_PREFIX = "uart-verify-scorecard@";

  /* ---------------- pure functions ---------------- */

  function parseScorecard(text) {
    let card;
    try { card = JSON.parse(text); }
    catch (e) { return { ok: false, error: "not valid JSON: " + e.message }; }
    if (!card || typeof card !== "object")
      return { ok: false, error: "scorecard root is not an object" };
    if (typeof card.schema !== "string" || !card.schema.startsWith(SCHEMA_PREFIX))
      return { ok: false, error: `unknown schema "${card.schema}" — expected ${SCHEMA_PREFIX}x (run the latest verify.py)` };
    if (!Array.isArray(card.matrix) || card.matrix.length === 0)
      return { ok: false, error: "missing or empty matrix — the harness must run the fixture matrix" };
    for (const r of card.matrix) {
      if (!r || typeof r.name !== "string" || typeof r.score !== "number" || !r.checks)
        return { ok: false, error: "matrix row malformed — regenerate with verify.py" };
    }
    if (!card.separation || typeof card.separation.sound !== "boolean")
      return { ok: false, error: "missing separation verdict — regenerate with verify.py" };
    return { ok: true, card };
  }

  function crossCheck(card) {
    const sha = card && card.design && card.design.sha256;
    if (!sha) return { fixture: null, match: null, note: "no design hash on this card (matrix-only run)" };
    const fix = ENG.FIXTURE_HASHES[sha];
    if (!fix) return { fixture: null, match: null,
      note: "unpublished design — no expected verdict; use the fixture matrix rows as your cross-check" };
    const cand = card.candidate;
    if (!cand || typeof cand.score !== "number")
      return { fixture: fix, match: null, note: "card recognized as a published fixture but carries no candidate row" };
    const match = Math.abs(cand.score - fix.score) < 1e-9;
    return { fixture: fix, match,
      note: `design is byte-identical to published fixture ${fix.name} — expected score ${ENG.score2(fix.score)}` };
  }

  /* ---------------- rendering ---------------- */

  function chip(b) { return `<span class="chip ${b ? "pass" : "fail"}">${b ? "1" : "0"}</span>`; }

  function checkHeaders(card) {
    const keys = Object.keys(card.matrix[0].checks);
    return keys.map(k => {
      const m = k.match(/^C(\d)/);
      const w = card.toolchain && card.toolchain.weights ? card.toolchain.weights[k] : null;
      return `<th title="${k}">${m ? "C" + m[1] : k}${w != null ? ` <span class="dim">w${w}</span>` : ""}</th>`;
    }).join("");
  }

  function matrixRows(card, candSha) {
    return card.matrix.map(r => {
      const isCand = candSha && r.sha256 && r.sha256 === candSha;
      const cells = Object.keys(card.matrix[0].checks).map(k => `<td>${chip(!!r.checks[k])}</td>`).join("");
      return `<tr class="${isCand ? "hl" : ""}">
        <td class="mono">${r.name}</td>${cells}
        <td class="num">${r.score.toFixed(2)}</td>
        <td class="mono" style="color:var(--faint)">bench(${r.sanity ?? "?"}, ${r.sustained ?? "?"})</td>
      </tr>`;
    }).join("");
  }

  function renderReport(mount, card) {
    const cc = crossCheck(card);
    const cand = card.candidate;
    const sound = card.separation.sound;
    const scoreTxt = cand ? cand.score.toFixed(2) : card.separation.gold.toFixed(2);

    const recog = cc.fixture
      ? (cc.match === true
          ? `<span class="ok">MATCH</span> — ${cc.note}`
          : cc.match === false
            ? `<span class="no">MISMATCH</span> — ${cc.note}, this card scored ${cand.score.toFixed(2)}`
            : cc.note)
      : cc.note;

    mount.innerHTML = `
      <div class="banner ${sound ? "good" : "bad"}">
        <div><div class="score">${scoreTxt}</div>
        <div class="sub">${cand ? `candidate <span class="mono">${cand.name}</span>` : "matrix-only run — gold score shown"}</div></div>
        <div class="sub" style="margin-left:auto;text-align:right">
          separation gold ${card.separation.gold.toFixed(2)} − max(naive) ${Number(card.separation.max_naive).toFixed(2)}
          = ${Number(card.separation.delta).toFixed(2)} ·
          <b style="color:${sound ? "var(--pass)" : "var(--fail)"}">${sound ? "SOUND" : "NOT SOUND"}</b><br>
          ${sound ? "gold strictly above every naive — the grading instrument is sound on this card."
                  : "gold is NOT strictly above the naive designs — do not trust this matrix."}
        </div>
      </div>

      <div class="notice">
        <b>Recognition:</b> ${recog}<br>
        <b>Toolchain:</b> <span class="mono">${card.toolchain ? card.toolchain.iverilog : "?"}</span>
        · python <span class="mono">${card.toolchain ? card.toolchain.python : "?"}</span>
        · generated <span class="mono">${card.generated_at || "?"}</span>
        ${card.design ? `· design <span class="mono">${card.design.name}</span>
        sha256 <span class="mono" style="word-break:break-all">${card.design.sha256}</span>
        (${card.design.bytes} bytes)` : ""}
      </div>

      <table class="data">
        <thead><tr><th>design</th>${checkHeaders(card)}<th>score</th><th>bench</th></tr></thead>
        <tbody>${matrixRows(card, card.design ? card.design.sha256 : null)}
        ${cand ? `<tr class="hl"><td class="mono">▶ candidate</td>${
            Object.keys(card.matrix[0].checks).map(k => `<td>${chip(!!cand.checks[k])}</td>`).join("")}
            <td class="num">${cand.score.toFixed(2)}</td>
            <td class="mono" style="color:var(--faint)">bench(${cand.sanity}, ${cand.sustained})</td></tr>` : ""}
        </tbody>
      </table>

      ${card.log ? `<details class="rawlog"><summary>raw simulation log (kept verbatim from the run)</summary><pre>${escapeHtml(card.log)}</pre></details>` : ""}`;

    mount.style.display = "";
  }

  function escapeHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /* ---------------- wiring ---------------- */

  function handleText(text) {
    const mount = document.getElementById("report");
    const res = parseScorecard(text);
    if (!res.ok) {
      mount.style.display = "";
      mount.innerHTML = `<div class="notice err"><b>Rejected.</b> ${res.error}</div>`;
      return;
    }
    renderReport(mount, res.card);
  }

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", () => {
      const dz = document.getElementById("dropzone");
      const file = document.getElementById("fileInput");

      file.addEventListener("change", () => {
        const f = file.files && file.files[0];
        if (!f) return;
        f.text().then(handleText);
      });

      ["dragenter", "dragover"].forEach(ev =>
        dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add("dragover"); }));
      ["dragleave", "drop"].forEach(ev =>
        dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove("dragover"); }));
      dz.addEventListener("drop", e => {
        const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) f.text().then(handleText);
      });

      const ex = document.getElementById("loadExample");
      if (ex) ex.addEventListener("click", () => {
        fetch("examples/scorecard-naive-b.json")
          .then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
          .then(handleText)
          .catch(err => {
            document.getElementById("report").innerHTML =
              `<div class="notice err"><b>Could not load the example.</b> ${err.message} — if you opened this page from disk, serve it over HTTP or drop a scorecard file manually.</div>`;
          });
      });
    });
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { parseScorecard, crossCheck };
  }
})();
