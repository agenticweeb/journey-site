/* journey.lab v2 — Track C: the 868-cycle frame, animated.
 *
 * Pure grid math is exported for node tests (scripts/test_v2.js); the rest is
 * canvas wiring. Every constant traces back to a source in the lab bundle:
 *
 *   gold_ref.v header   "start@434, D0..D7@434+868k, stop@8246, valid registered @8248"
 *   naive_b_cpb870.v    CYCLES_PER_BIT=870 → HALF = 870/2 = 435 (integer division),
 *                       STOP_AT = 435 + 9*870 = 8265. (Its inline comments say 434/8246 —
 *                       stale, copied from gold; the computed values are 435/8265.)
 *   tb_checks.v (C2)    tester must observe valid 8246..8250 cycles after the start edge
 *                       (stop-center sample 8246, +1 registered output, +1 tester view)
 *   measured 2026-12-10 Icarus 13.0: gold DEADLINE 8248 / 8248;
 *                       naive_b DEADLINE 8268 / 8266 (±1 sender-edge alignment)
 *   starter metronome   framing_err pulses Δ 8680 cycles (bench: 75748, 84428, … — 10 total)
 *
 * This page is a computed visualization, not a simulation: the animated grid is
 * arithmetic from those sources; the measured values are quoted from the real run.
 */
"use strict";

(function () {
  /* ------------------------------------------------------------------ */
  /* Pure grid math (node-testable)                                      */
  /* ------------------------------------------------------------------ */

  const CPB_TRUE = 100e6 / 115200;          // 868.0556 — the true bit period
  const WINDOW = { lo: 8246, hi: 8250, center: 8248 };   // tb_checks.v C2
  const FRAME_CYCLES = 10 * 868;            // 8680 (start + 8 data + stop, at cpb 868)
  const BYTE_EXAMPLE = 0x55;                // 'U' — alternating bits, the classic bench byte

  /* Sampling grid a design with a given CYCLES_PER_BIT actually uses.
   * Mirrors the fixture RTL exactly: HALF = cpb/2 (integer division),
   * start verified at HALF, data bit k at HALF + (k+1)*cpb, stop at HALF + 9*cpb.
   * validAt = what the synchronous tester sees: sample +1 registered +1 tester view. */
  function frameGrid(cpb) {
    const half = Math.floor(cpb / 2);
    const data = [];
    for (let k = 0; k < 8; k++) data.push(half + (k + 1) * cpb);
    const stopSample = half + 9 * cpb;
    return {
      cpb, half, startVerify: half, data, stopSample,
      validAt: stopSample + 2,
      samples: [half].concat(data, [stopSample])
    };
  }

  const GOLD = frameGrid(868);   // startVerify 434, D0..D7 1302..7378, stop 8246, tester 8248
  const TRAP = frameGrid(870);   // startVerify 435, D0..D7 1305..7395, stop 8265, tester 8267

  function inWindow(cycle) { return cycle >= WINDOW.lo && cycle <= WINDOW.hi; }

  /* Per-sample drift of the trap grid vs the gold grid: +1 at start-verify
   * (435 vs 434), then +2 per bit — +19 by the stop-bit center. */
  function driftSeries() {
    return GOLD.samples.map((g, i) => ({ i, gold: g, trap: TRAP.samples[i], delta: TRAP.samples[i] - g }));
  }

  /* Drift budget: sampling mid-bit tolerates ±half a bit (434 cycles at cpb 868).
   * A sender off by pct% shifts the true stop-center by pct/100 * CPB_TRUE * 9.5 periods.
   * C4 sends ±2.00% — the drift stays under half a bit, so gold's mid-bit sampling
   * still reads every bit correctly (gold passes C4 — real, verified). */
  function senderDriftAtStop(pct) {
    return (pct / 100) * CPB_TRUE * 9.5;
  }
  function halfBitBudget() { return 868 / 2; }

  /* Starter bug: framing_err pulses on an 8680-cycle metronome. */
  const METRONOME = { period: 8680, benchFirst: [75748, 84428], benchCount: 10, fixCount: 0 };

  /* Measured deadlines, quoted verbatim from the 2026-12-10 run. */
  const MEASURED = {
    gold: [8248, 8248],
    trap: [8268, 8266],
    toolchain: "Icarus Verilog 13.0 (stable) (v13_0)",
    date: "2026-12-10"
  };

  /* LSB-first bit levels of the example byte (for the waveform). */
  function bitLevels(byte) {
    const out = [];
    for (let k = 0; k < 8; k++) out.push((byte >> k) & 1);
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Exports (node + browser)                                            */
  /* ------------------------------------------------------------------ */

  const API = { CPB_TRUE, WINDOW, FRAME_CYCLES, BYTE_EXAMPLE, GOLD, TRAP,
                METRONOME, MEASURED, frameGrid, inWindow, driftSeries,
                senderDriftAtStop, halfBitBudget, bitLevels };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = API;
  }
  if (typeof window === "undefined") return;

  window.TIMELINE = API;

  /* ------------------------------------------------------------------ */
  /* Canvas helpers                                                      */
  /* ------------------------------------------------------------------ */

  const C = {
    accent: "#F5A524", accentDim: "rgba(245,165,36,.11)",
    fail: "#E5645A", pass: "#3FB97F",
    ink: "#E7ECF2", muted: "#93A1B0", faint: "#5E6C7B",
    line: "rgba(38,51,64,.55)", lineSoft: "rgba(38,51,64,.30)"
  };

  const REDUCED = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function prepCanvas(canvas, cssH) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = cssH;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.height = h + "px";
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  /* One 8N1 frame of `byte` as step segments: [{x0, x1, level}].
   * Domain: idl0 .. idl0+FRAME_CYCLES (+ margins handled by caller). */
  function frameSegments(byte, cpb, idl0) {
    const segs = [{ x0: idl0 - 600, x1: idl0, level: 1 }];               // idle before
    segs.push({ x0: idl0, x1: idl0 + cpb, level: 0 });                    // start
    const bits = bitLevels(byte);
    for (let k = 0; k < 8; k++)
      segs.push({ x0: idl0 + cpb * (k + 1), x1: idl0 + cpb * (k + 2), level: bits[k] });
    segs.push({ x0: idl0 + cpb * 9, x1: idl0 + cpb * 10, level: 1 });     // stop
    segs.push({ x0: idl0 + cpb * 10, x1: idl0 + cpb * 10 + 600, level: 1 }); // idle after
    return segs;
  }

  function drawWave(ctx, segs, dom, w, yHi, yLo, color) {
    ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.lineJoin = "round";
    ctx.beginPath();
    segs.forEach(s => {
      const x0 = (s.x0 - dom.a) / (dom.b - dom.a) * w;
      const x1 = (s.x1 - dom.a) / (dom.b - dom.a) * w;
      const y = s.level ? yHi : yLo;
      ctx.moveTo(x0, y); ctx.lineTo(x1, y);
      if (s.x1 < dom.b) { const xn = (s.x1 - dom.a) / (dom.b - dom.a) * w;
        ctx.lineTo(xn, s.level ? yLo : yHi); }
    });
    ctx.stroke();
  }

  /* ------------------------------------------------------------------ */
  /* Main scope (one frame + playhead + dropping sample markers)         */
  /* ------------------------------------------------------------------ */

  function mountScope(sectionRoot) {
    const canvas = sectionRoot.querySelector("#scope");
    const readout = sectionRoot.querySelector("#scopeReadout");
    const inset = sectionRoot.querySelector("#scopeInset");
    if (!canvas) return null;

    const DOM = { a: -600, b: FRAME_CYCLES + 600 };
    const H = 172, YHI = 46, YLO = 116;
    const segs = frameSegments(BYTE_EXAMPLE, 868, 0);

    const state = {
      mode: "gold",            // gold | trap | overlay
      t: DOM.a, playing: false, speed: 1,
      born: {},                // sample key -> timestamp when playhead passed it
      lastFrame: performance.now(), done: false
    };
    const BASE_CPS = 960;      // cycles per second at 1x (full sweep ≈ 9.7 s)

    const markers = [];
    GOLD.samples.forEach((g, i) => markers.push({
      key: "g" + i, cyc: g, kind: i === 0 ? "start" : (i === 9 ? "stop" : "D" + (i - 1)),
      grid: "gold" }));
    TRAP.samples.forEach((g, i) => markers.push({
      key: "t" + i, cyc: g, kind: i === 0 ? "start" : (i === 9 ? "stop" : "D" + (i - 1)),
      grid: "trap" }));

    function visibleMarkers() {
      if (state.mode === "gold") return markers.filter(m => m.grid === "gold");
      if (state.mode === "trap") return markers.filter(m => m.grid === "trap");
      return markers;
    }

    function draw() {
      const { ctx, w } = prepCanvas(canvas, H);
      const X = c => (c - DOM.a) / (DOM.b - DOM.a) * w;

      /* bit-boundary grid + labels */
      ctx.font = "10px 'IBM Plex Mono', monospace";
      ctx.textAlign = "center";
      for (let k = 0; k <= 10; k++) {
        const x = X(k * 868);
        ctx.strokeStyle = C.lineSoft; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, 20); ctx.lineTo(x, H - 30); ctx.stroke();
        if (k < 10) {
          ctx.fillStyle = C.faint;
          const lbl = k === 0 ? "start" : k === 9 ? "stop" : "D" + (k - 1);
          ctx.fillText(lbl, X((k + 0.5) * 868), 14);
        }
      }
      /* idle margins rule */
      ctx.strokeStyle = C.line; ctx.beginPath();
      ctx.moveTo(0, YHI); ctx.lineTo(X(-600), YHI); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(X(FRAME_CYCLES + 600), YHI); ctx.lineTo(w, YHI); ctx.stroke();

      /* tester window band (under the trace; the inset shows it magnified) */
      ctx.fillStyle = "rgba(63,185,127,.16)";
      ctx.fillRect(X(WINDOW.lo) - 1, 24, Math.max(2, X(WINDOW.hi) - X(WINDOW.lo)), H - 54);
      ctx.strokeStyle = C.pass; ctx.lineWidth = 1;
      ctx.strokeRect(X(WINDOW.lo) - 1, 24, Math.max(2, X(WINDOW.hi) - X(WINDOW.lo)), H - 54);
      ctx.fillStyle = C.pass; ctx.textAlign = "left";
      ctx.font = "10px 'IBM Plex Mono', monospace";
      ctx.fillText("▼ tester window 8246–8250", Math.min(X(WINDOW.lo) + 6, w - 178), 30);

      drawWave(ctx, segs, DOM, w, YHI, YLO, C.accent);

      /* sample markers */
      ctx.textAlign = "center";
      visibleMarkers().forEach((m, idx) => {
        if (state.born[m.key] === undefined) return;
        const x = X(m.cyc);
        const color = m.grid === "gold" ? C.accent : C.fail;
        const label = m.kind === "start" ? "start-verify" : m.kind;
        const above = idx % 2 === 0;
        ctx.strokeStyle = color; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, YLO); ctx.lineTo(x, above ? 34 : H - 32); ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(x, yAt(m.cyc), 3, 0, Math.PI * 2); ctx.fill();
        ctx.fillText(m.cyc + (label === "stop" ? " ●" : ""), x, above ? 30 : H - 18);
      });

      /* playhead */
      if (!state.done) {
        const x = X(state.t);
        ctx.strokeStyle = C.ink; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, 20); ctx.lineTo(x, H - 30); ctx.stroke();
      }
    }

    /* y position on the trace for a cycle (for dot placement) */
    function yAt(cyc) {
      const c = ((cyc % 868) + 868) % 868;
      let level;
      if (cyc < 0 || cyc >= FRAME_CYCLES) level = 1;
      else if (cyc < 868) level = 0;
      else if (cyc >= 9 * 868) level = 1;
      else level = bitLevels(BYTE_EXAMPLE)[Math.floor(cyc / 868) - 1];
      return level ? YHI : YLO;
    }

    function updateReadout() {
      const t = Math.round(state.t);
      let region = "idle";
      if (t >= 0 && t < 868) region = "start bit";
      else if (t >= 868 && t < 9 * 868) region = "data D" + (Math.floor(t / 868) - 1);
      else if (t >= 9 * 868 && t < FRAME_CYCLES) region = "stop bit";
      const passed = visibleMarkers().filter(m => state.born[m.key] !== undefined);
      const last = passed[passed.length - 1];
      let drift = "";
      if (state.mode !== "gold" && last) {
        const idx = TRAP.samples.indexOf(last.cyc);
        if (idx >= 0) drift = ` · trap−gold Δ +${TRAP.samples[idx] - GOLD.samples[idx]}`;
      }
      readout.innerHTML =
        `cycle <b>${t >= 0 ? t : 0}</b> · ${region}` +
        (last ? ` · last sample <b>${last.cyc}</b> (${last.grid} ${last.kind})${drift}` : "") +
        ` · byte 0x55 LSB-first`;
    }

    function tick(now) {
      if (!state.playing) return;
      const dt = (now - state.lastFrame) / 1000; state.lastFrame = now;
      state.t += dt * BASE_CPS * state.speed;
      visibleMarkers().forEach(m => {
        if (state.born[m.key] === undefined && state.t >= m.cyc) state.born[m.key] = now;
      });
      if (state.t >= DOM.b) { state.t = DOM.b; state.done = true; state.playing = false; syncButtons(); }
      draw(); updateReadout(); drawInset();
      if (state.playing) requestAnimationFrame(tick);
    }

    /* ---- magnified tester window (8150..8350) ---- */
    function drawInset() {
      if (!inset) return;
      const { ctx, w } = prepCanvas(inset, 120);
      const Z = { a: 8150, b: 8350 }, H2 = 120, YH2 = 40, YL2 = 86;
      const X = c => (c - Z.a) / (Z.b - Z.a) * w;

      ctx.strokeStyle = C.line; ctx.lineWidth = 1;
      for (let c = 8150; c <= 8350; c += 50) {
        ctx.beginPath(); ctx.moveTo(X(c), 18); ctx.lineTo(X(c), H2 - 26); ctx.stroke();
        ctx.fillStyle = C.faint; ctx.font = "10px 'IBM Plex Mono', monospace";
        ctx.textAlign = "center";
        if (X(c) < 18) ctx.textAlign = "left";
        if (X(c) > w - 18) ctx.textAlign = "right";
        ctx.fillText(c, X(c), H2 - 10);
      }
      /* stop-bit trace (high) */
      ctx.strokeStyle = C.accent; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(X(Z.a), YH2); ctx.lineTo(X(Z.b), YH2); ctx.stroke();

      /* tester window band */
      ctx.fillStyle = "rgba(63,185,127,.16)";
      ctx.fillRect(X(WINDOW.lo), 18, X(WINDOW.hi) - X(WINDOW.lo), H2 - 44);
      ctx.strokeStyle = C.pass;
      ctx.strokeRect(X(WINDOW.lo), 18, X(WINDOW.hi) - X(WINDOW.lo), H2 - 44);
      ctx.fillStyle = C.pass; ctx.font = "10px 'IBM Plex Mono', monospace"; ctx.textAlign = "center";
      ctx.fillText("window 8246–8250 · center 8248", X(WINDOW.center), 14);

      /* gold stop sample + valid */
      if (state.mode !== "trap") {
        ctx.fillStyle = C.accent;
        ctx.beginPath(); ctx.arc(X(8246), YH2, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = C.accent;
        ctx.beginPath(); ctx.moveTo(X(8248), YH2); ctx.lineTo(X(8248), YL2); ctx.stroke();
        ctx.fillStyle = C.accent; ctx.textAlign = "left";
        ctx.fillText("gold valid 8248 (measured 8248, 8248)", X(8248) + 6, YL2 - 8);
      }
      /* trap stop sample + valid range */
      if (state.mode !== "gold") {
        ctx.strokeStyle = C.fail; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(X(8265), YH2, 3.5, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(X(8267), YH2); ctx.lineTo(X(8267), YL2); ctx.stroke();
        /* ±1 measured jitter bracket */
        ctx.beginPath(); ctx.moveTo(X(8266), YL2 - 16); ctx.lineTo(X(8268), YL2 - 16); ctx.stroke();
        ctx.fillStyle = C.fail; ctx.textAlign = "left";
        ctx.fillText("trap valid 8266–8268 — outside", X(8267) + 6, YL2 - 8);
        if (X(8267) + 6 > w - 170) { ctx.textAlign = "right";
          ctx.fillText("trap valid 8266–8268 — outside", w - 6, YL2 - 8); }
      }
      /* playhead sync */
      if (state.t > Z.a && state.t < Z.b && !state.done) {
        ctx.strokeStyle = C.ink;
        ctx.beginPath(); ctx.moveTo(X(state.t), 18); ctx.lineTo(X(state.t), H2 - 26); ctx.stroke();
      }
    }

    /* ---- controls ---- */
    const btnPlay = sectionRoot.querySelector("#scopePlay");
    const btnRestart = sectionRoot.querySelector("#scopeRestart");
    const modeBtns = Array.from(sectionRoot.querySelectorAll("[data-mode]"));
    const speedBtns = Array.from(sectionRoot.querySelectorAll("[data-speed]"));

    function syncButtons() {
      if (btnPlay) btnPlay.textContent = state.playing ? "pause" : (state.done ? "done — restart" : "play");
      modeBtns.forEach(b => b.classList.toggle("on", b.dataset.mode === state.mode));
      speedBtns.forEach(b => b.classList.toggle("on", Number(b.dataset.speed) === state.speed));
    }

    function reset(markersBorn) {
      state.t = DOM.a; state.done = false; state.lastFrame = performance.now();
      state.born = markersBorn ? Object.assign({}, state.born) : {};
      draw(); updateReadout(); drawInset();
    }

    if (btnPlay) btnPlay.addEventListener("click", () => {
      if (REDUCED) return;
      if (state.done) { reset(false); }
      state.playing = !state.playing; state.lastFrame = performance.now();
      syncButtons();
      if (state.playing) requestAnimationFrame(tick);
    });
    if (btnRestart) btnRestart.addEventListener("click", () => {
      reset(false); state.playing = !REDUCED; syncButtons();
      if (state.playing) requestAnimationFrame(tick);
    });
    modeBtns.forEach(b => b.addEventListener("click", () => {
      state.mode = b.dataset.mode;
      /* show every marker the playhead already passed for the active grid; hide the rest */
      markers.forEach(m => {
        const active = state.mode === "overlay" || m.grid === state.mode;
        if (!active) delete state.born[m.key];
        else if (state.t >= m.cyc && state.born[m.key] === undefined) state.born[m.key] = 1;
      });
      syncButtons(); draw(); updateReadout(); drawInset();
    }));
    speedBtns.forEach(b => b.addEventListener("click", () => {
      state.speed = Number(b.dataset.speed); syncButtons();
    }));

    /* reduced motion or first paint: show the final frame, all markers dropped */
    if (REDUCED) {
      markers.forEach(m => { state.born[m.key] = 1; });
      state.t = DOM.b; state.done = true;
      if (btnPlay) btnPlay.disabled = true;
    } else {
      markers.forEach(m => { state.born[m.key] = undefined; delete state.born[m.key]; });
    }
    syncButtons(); draw(); updateReadout(); drawInset();

    window.addEventListener("resize", () => { draw(); drawInset(); });

    return state;
  }

  /* ------------------------------------------------------------------ */
  /* Starter metronome strip (3 back-to-back frames, pulses Δ 8680)      */
  /* ------------------------------------------------------------------ */

  function mountMetronome(sectionRoot) {
    const canvas = sectionRoot.querySelector("#metro");
    if (!canvas) return;
    const N = 3, dom = { a: -300, b: N * FRAME_CYCLES + 300 };
    const H = 138, YHI = 40, YLO = 84;

    function draw() {
      const { ctx, w } = prepCanvas(canvas, H);
      const X = c => (c - dom.a) / (dom.b - dom.a) * w;
      ctx.font = "10px 'IBM Plex Mono', monospace"; ctx.textAlign = "center";

      for (let f = 0; f < N; f++) {
        const off = f * FRAME_CYCLES;
        const segs = frameSegments(BYTE_EXAMPLE, 868, off).filter(s => s.x0 < dom.b && s.x1 > dom.a);
        drawWave(ctx, segs, dom, w, YHI, YLO, f === 0 ? C.accent : "rgba(245,165,36,.55)");
        ctx.fillStyle = C.faint;
        ctx.textAlign = "center";
        ctx.fillText("frame " + (f + 1) + " · Δ 8680", X(off + FRAME_CYCLES / 2), H - 8);
        if (f > 0) {
          /* framing_err pulse: the unre-armed FSM mis-frames every following frame */
          const px = X(off + 8246);
          ctx.strokeStyle = C.fail; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.moveTo(px, YLO + 14); ctx.lineTo(px, YLO + 30); ctx.stroke();
          ctx.fillStyle = C.fail;
          ctx.textAlign = "center";
          if (px > w - 46) ctx.textAlign = "right";
          if (px < 46) ctx.textAlign = "left";
          ctx.fillText("framing_err", px, YLO + 42);
        }
      }
    }
    draw();
    window.addEventListener("resize", draw);
  }

  /* ------------------------------------------------------------------ */
  /* Hero mini-scope (index): slow scrolling frame trace                 */
  /* ------------------------------------------------------------------ */

  function mountMiniScope(canvas) {
    if (!canvas) return;
    const H = 64, YHI = 18, YLO = 46;
    const seg = frameSegments(BYTE_EXAMPLE, 868, 0);
    const span = FRAME_CYCLES + 1200;

    function draw(off) {
      const { ctx, w } = prepCanvas(canvas, H);
      const segs = seg.map(s => ({ x0: s.x0 + off, x1: s.x1 + off, level: s.level }));
      const dom = { a: 0, b: span };
      ctx.clearRect(0, 0, w, H);
      drawWave(ctx, segs, dom, w, YHI, YLO, C.accent);
    }

    if (REDUCED) { draw(0); return; }
    let off = 0, last = performance.now(), raf = null;
    function loop(now) {
      off = (off + (now - last) / 1000 * 340) % span; last = now;
      draw(off); raf = requestAnimationFrame(loop);
    }
    /* start only when visible; stop when off-screen (IntersectionObserver) */
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(entries => {
        entries.forEach(e => {
          if (e.isIntersecting && raf === null) { last = performance.now(); raf = requestAnimationFrame(loop); }
          else if (!e.isIntersecting && raf !== null) { cancelAnimationFrame(raf); raf = null; }
        });
      }, { threshold: 0 });
      io.observe(canvas);
    } else { raf = requestAnimationFrame(loop); }
    draw(0);
  }

  /* ------------------------------------------------------------------ */
  /* Page wiring (timeline.html)                                         */
  /* ------------------------------------------------------------------ */

  document.addEventListener("DOMContentLoaded", () => {
    const root = document;
    if (root.querySelector("#scope")) {
      mountScope(root);
      mountMetronome(root);

      /* sampling table from the same constants */
      const tbody = root.querySelector("#gridTable tbody");
      if (tbody) {
        const names = ["start-verify", "D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "stop sample"];
        GOLD.samples.forEach((g, i) => {
          const t = TRAP.samples[i];
          const tr = document.createElement("tr");
          tr.innerHTML = `<td class="mono">${names[i]}</td>` +
            `<td class="num">${g}</td>` +
            `<td class="num">${t}</td>` +
            `<td class="num">+${t - g}</td>` +
            `<td>${g === 8246 ? "8246 ≤ 8250 ✓ (window)" : "—"}</td>` +
            `<td>${t === 8265 ? "8265 &gt; 8250 ✗" : "—"}</td>`;
          tbody.appendChild(tr);
        });
        const tr2 = document.createElement("tr");
        tr2.innerHTML = `<td class="mono">tester-visible valid</td>` +
          `<td class="num">8248</td><td class="num">8267 ±1</td><td class="num">+19</td>` +
          `<td>measured 8248, 8248 ✓</td><td>measured 8268, 8266 ✗</td>`;
        tbody.appendChild(tr2);
      }
    }

    /* index hero mini-scope */
    const mini = root.querySelector("#miniScope");
    if (mini) mountMiniScope(mini);

    /* scroll reveal (subtle, once, respects reduced motion) */
    if (!REDUCED && "IntersectionObserver" in window) {
      const blocks = document.querySelectorAll("section.block, .hero");
      blocks.forEach(b => b.classList.add("reveal"));
      const io = new IntersectionObserver(entries => {
        entries.forEach(e => {
          if (e.isIntersecting) { e.target.classList.add("revealed"); io.unobserve(e.target); }
        });
      }, { threshold: 0.06 });
      blocks.forEach(b => io.observe(b));
    }
  });
})();
