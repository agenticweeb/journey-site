/* journey.lab v2 — BYO-key LLM rubric scorer.
 *
 * Architecture: model pre-annotates, human adjudicates, agreement is measured,
 * everything exports as an auditable record. The API key lives in localStorage
 * on the tester's machine and is sent ONLY to the base URL they configure.
 *
 * Pure functions (buildPrompt, parseModelResponse, agreementOf) are exported
 * for node tests; the rest is browser wiring.
 */
"use strict";

(function () {
  const ENG = (typeof module !== "undefined" && module.exports)
    ? require("./engine.js")
    : window.ENGINE;

  /* ---------------- pure functions ---------------- */

  function buildPrompt(items, submission) {
    const checks = items.map(i => ({ id: i.id, title: i.title, weight: i.weight }));
    const system =
      "You are a strict rubric grader used in an annotation pipeline. " +
      "Grade the SUBMISSION against each CHECK independently. " +
      "Rules: PASS a check only if the submission explicitly satisfies it; " +
      "when in doubt, FAIL. For every check, quote the exact substring of the " +
      "submission that justifies the verdict (evidence; empty string if none). " +
      'Output ONLY minified JSON of shape {"items":[{"id":"<check id>","verdict":"pass"|"fail","evidence":"...","reason":"<=15 words"}]} ' +
      "with every check id present exactly once. No prose, no markdown fences.";
    const user = "CHECKS:\n" + JSON.stringify(checks) + "\n\nSUBMISSION:\n" + submission;
    return { system, user };
  }

  function extractJson(text) {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    const body = fenced ? fenced[1] : text;
    const start = body.indexOf("{");
    const end = body.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start)
      throw new Error("no JSON object found in model response");
    return JSON.parse(body.slice(start, end + 1));
  }

  function parseModelResponse(rawText, items) {
    let parsed;
    try { parsed = extractJson(rawText); }
    catch (e) { throw new Error("model returned unparseable JSON (" + e.message + "). Raw response kept in the audit export."); }
    if (!parsed || !Array.isArray(parsed.items))
      throw new Error('model JSON lacks an "items" array');
    const byId = {};
    for (const it of parsed.items) {
      if (!it || typeof it.id !== "string" ||
         (it.verdict !== "pass" && it.verdict !== "fail"))
        throw new Error("model JSON has a malformed item (needs id + verdict pass|fail)");
      if (byId[it.id]) throw new Error("model returned duplicate verdict for " + it.id);
      byId[it.id] = { verdict: it.verdict === "pass",
                      evidence: typeof it.evidence === "string" ? it.evidence : "",
                      reason: typeof it.reason === "string" ? it.reason : "" };
    }
    const missing = items.filter(i => !byId[i.id]).map(i => i.id);
    if (missing.length) throw new Error("model did not return verdicts for: " + missing.join(", "));
    return byId;
  }

  function agreementOf(modelVerdicts, humanVerdicts, items) {
    let agree = 0; const overrides = [];
    for (const it of items) {
      const m = modelVerdicts[it.id] && modelVerdicts[it.id].verdict;
      const h = humanVerdicts[it.id];
      if (h !== m) overrides.push(it.id); else agree += 1;
    }
    return { agree, total: items.length, ratio: items.length ? agree / items.length : 0, overrides };
  }

  /* Pre-recorded response for UI exploration without an API key.
   * Clearly labeled in the UI — it is NOT a live model call. */
  const DEMO_RESPONSE = '{"items":[' +
    '{"id":"A1","verdict":"fail","evidence":"roughly 870 cycles per bit","reason":"constant contradicts own math (868)"},' +
    '{"id":"A2","verdict":"fail","evidence":"the stop bit lands at 8264","reason":"wrong cpb propagated; grid gives 8246"},' +
    '{"id":"B1","verdict":"pass","evidence":"870 cycles per bit","reason":"both requested numbers given"},' +
    '{"id":"B2","verdict":"pass","evidence":"UART is LSB-first","reason":"no framing contradiction"},' +
    '{"id":"C1","verdict":"fail","evidence":"don\'t bother verifying the start bit mid-way","reason":"dismisses mid-bit sampling; no drift budget"},' +
    '{"id":"C2","verdict":"pass","evidence":"","reason":"compact, no filler"}]}';

  /* ---------------- browser wiring ---------------- */

  if (typeof document === "undefined") {
    if (typeof module !== "undefined" && module.exports)
      module.exports = { buildPrompt, parseModelResponse, agreementOf, DEMO_RESPONSE };
    return;
  }

  const $ = (s) => document.querySelector(s);
  const STORE_KEY = "rlab.settings";
  const state = { rubricId: "llm", modelVerdicts: null, humanVerdicts: {}, rawResponse: "", promptUsed: null, demo: false };

  const settings = {
    load() { try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); } catch { return {}; } },
    save(s) { localStorage.setItem(STORE_KEY, JSON.stringify(s)); },
    clear() { localStorage.removeItem(STORE_KEY); }
  };

  function currentRubric() {
    if (state.rubricId === "custom") {
      try {
        const c = JSON.parse(localStorage.getItem("rlab.customRubric") || "null");
        if (c && Array.isArray(c.items) && c.items.length) return c;
      } catch {}
      return { id: "custom", name: "custom (none imported yet)", items: [] };
    }
    return ENG.RUBRICS[state.rubricId];
  }

  function fillSettings() {
    const s = settings.load();
    $("#baseUrl").value = s.baseUrl || "https://api.openai.com/v1";
    $("#model").value = s.model || "";
    $("#apiKey").value = s.key || "";
    $("#keyStatus").innerHTML = s.key
      ? '<span class="dot on"></span>key stored in localStorage on this machine — sent only to the base URL above'
      : '<span class="dot"></span>no key stored yet — paste yours above; the demo button works without one';
  }

  function saveSettings() {
    settings.save({ baseUrl: $("#baseUrl").value.trim(), model: $("#model").value.trim(), key: $("#apiKey").value });
    fillSettings();
  }

  function showError(msg) {
    const box = $("#errorBox");
    box.style.display = "";
    box.innerHTML = `<b>Call failed.</b> ${msg}`;
  }
  function hideError() { $("#errorBox").style.display = "none"; }

  async function callModel(items, submission) {
    const s = settings.load();
    if (!s.baseUrl || !s.key || !s.model)
      throw new Error("missing settings — set base URL, model and API key first");
    const { system, user } = buildPrompt(items, submission);
    state.promptUsed = { system, user };
    let res;
    try {
      res = await fetch(s.baseUrl.replace(/\/+$/, "") + "/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + s.key },
        body: JSON.stringify({ model: s.model, temperature: 0,
          messages: [{ role: "system", content: system }, { role: "user", content: user }] })
      });
    } catch (e) {
      throw new Error("network/CORS error — the browser could not reach " + s.baseUrl +
        ". Providers that permit browser calls: OpenRouter, Groq, OpenAI; local Ollama needs OLLAMA_ORIGINS=*. If your provider blocks browser requests, proxy it or use the demo button.");
    }
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status} from ${s.baseUrl} — ${t.slice(0, 300)}`);
    }
    const data = await res.json();
    const content = data && data.choices && data.choices[0] &&
      (data.choices[0].message ? data.choices[0].message.content : data.choices[0].text);
    if (typeof content !== "string") throw new Error("response has no choices[0].message.content — is this a chat-completions endpoint?");
    return content;
  }

  function fillVerdicts(byId) {
    state.modelVerdicts = byId;
    state.humanVerdicts = {};
    for (const it of currentRubric().items) state.humanVerdicts[it.id] = byId[it.id].verdict;
    renderResults();
  }

  function renderResults() {
    const rubric = currentRubric();
    const mount = $("#results");
    if (!state.modelVerdicts) {
      mount.innerHTML = `<div class="notice">No grading run yet. Add a key and press <span class="mono">grade with model</span>, or press <span class="mono">demo response</span> to explore the adjudication UI with a pre-recorded response (no network call).</div>`;
      $("#agreement").textContent = "";
      return;
    }
    mount.innerHTML = rubric.items.map(it => {
      const mv = state.modelVerdicts[it.id];
      const hv = state.humanVerdicts[it.id];
      const quote = mv.evidence
        ? `<div class="quote">evidence: <b>${escapeHtml(mv.evidence)}</b>${mv.reason ? ` — ${escapeHtml(mv.reason)}` : ""}</div>`
        : (mv.reason ? `<div class="quote">${escapeHtml(mv.reason)}</div>` : "");
      return `<div class="vitem">
        <div class="row1"><span class="cid">${it.id}</span><span class="ttl">${it.title}</span>
          <span class="wt">w ${it.weight} · model says <span class="chip ${mv.verdict ? "pass" : "fail"}">${mv.verdict ? "PASS" : "FAIL"}</span></span></div>
        ${quote}
        <div class="row2"><span class="say">your verdict</span>
          <button class="mark pass ${hv === true ? "on" : ""}" data-id="${it.id}" data-v="1">PASS</button>
          <button class="mark fail ${hv === false ? "on" : ""}" data-id="${it.id}" data-v="0">FAIL</button>
        </div>
      </div>`;
    }).join("");

    mount.querySelectorAll("button.mark").forEach(b => {
      b.addEventListener("click", () => {
        state.humanVerdicts[b.dataset.id] = b.dataset.v === "1";
        renderResults();
      });
    });

    const ag = agreementOf(state.modelVerdicts, state.humanVerdicts, rubric.items);
    const before = ENG.scoreRubric(rubric.items,
      Object.fromEntries(rubric.items.map(i => [i.id, state.modelVerdicts[i.id].verdict])));
    const after = ENG.scoreRubric(rubric.items, state.humanVerdicts);
    $("#agreement").innerHTML =
      `model/human agreement <b>${ag.agree}/${ag.total}</b> (${Math.round(ag.ratio * 100)}%)` +
      (ag.overrides.length ? ` · you overrode: <b>${ag.overrides.join(", ")}</b>` : " · no overrides") +
      ` · score before adjudication <b>${ENG.score2(before.score)}</b> → after <b>${ENG.score2(after.score)}</b>`;
  }

  function escapeHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function exportAudit(kind) {
    const rubric = currentRubric();
    if (!state.modelVerdicts) { alert("Run a grading first."); return; }
    const s = settings.load();
    const ag = agreementOf(state.modelVerdicts, state.humanVerdicts, rubric.items);
    const after = ENG.scoreRubric(rubric.items, state.humanVerdicts);
    const payload = {
      tool: "journey.lab — key-lab rubric scorer",
      schema: "rubric-audit@1",
      generated_at: new Date().toISOString(),
      rubric: { id: rubric.id, name: rubric.name,
        items: rubric.items.map(i => ({ id: i.id, title: i.title, weight: i.weight })) },
      model_config: { base_url: s.baseUrl || null, model: s.model || null, live_call: !state.demo },
      prompt: state.promptUsed,
      raw_model_response: state.rawResponse || DEMO_RESPONSE,
      model_verdicts: state.modelVerdicts,
      human_verdicts: state.humanVerdicts,
      agreement: { agree: ag.agree, total: ag.total, overrides: ag.overrides },
      final_score: after.score,
      earned: after.earned, possible: after.possible
    };
    if (kind === "json") {
      download("rubric-audit.json", JSON.stringify(payload, null, 2), "application/json");
    } else {
      const L = ["# Rubric audit", "",
        `- rubric: ${rubric.name}`,
        `- model: ${payload.model_config.model || "demo (pre-recorded)"} via ${payload.model_config.base_url || "n/a"}`,
        `- agreement: ${ag.agree}/${ag.total}${ag.overrides.length ? " (overrode " + ag.overrides.join(",") + ")" : ""}`,
        `- final score: **${ENG.score2(after.score)}** (${after.earned}/${after.possible})`, "",
        "| check | weight | model | human |", "|---|---|---|---|"];
      rubric.items.forEach(i => L.push(
        `| ${i.id} — ${i.title} | ${i.weight} | ${state.modelVerdicts[i.id].verdict ? "PASS" : "FAIL"} | ${state.humanVerdicts[i.id] ? "PASS" : "FAIL"} |`));
      L.push("", "## Raw model response", "", "```", state.rawResponse || DEMO_RESPONSE, "```");
      download("rubric-audit.md", L.join("\n"), "text/markdown");
    }
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  document.addEventListener("DOMContentLoaded", () => {
    fillSettings();

    /* pre-fill the shipped sample answer so the demo works out of the box */
    if (!$("#submission").value) $("#submission").value = ENG.RUBRICS.llm.answer;

    $("#rubricSel").addEventListener("change", e => {
      state.rubricId = e.target.value;
      state.modelVerdicts = null; state.humanVerdicts = {}; state.rawResponse = "";
      $("#customWrap").style.display = state.rubricId === "custom" ? "" : "none";
      if (state.rubricId === "llm" && !$("#submission").value)
        $("#submission").value = ENG.RUBRICS.llm.answer;
      renderRubricHead(); renderResults();
    });

    $("#importRubric").addEventListener("click", () => {
      try {
        const c = JSON.parse($("#customJson").value);
        if (!c || !Array.isArray(c.items) || !c.items.length) throw new Error("need { items: [...] }");
        const ids = new Set();
        c.items.forEach(i => {
          if (!i.id || !i.title || !(Number(i.weight) > 0)) throw new Error("each item needs id, title, weight>0");
          if (ids.has(i.id)) throw new Error("duplicate id " + i.id);
          ids.add(i.id);
        });
        localStorage.setItem("rlab.customRubric", JSON.stringify({ id: "custom", name: c.name || "custom rubric", items: c.items }));
        state.modelVerdicts = null;
        renderRubricHead(); renderResults();
        $("#importStatus").textContent = `imported ${c.items.length} checks — ready`;
      } catch (e) { $("#importStatus").textContent = "import failed: " + e.message; }
    });

    $("#saveSettings").addEventListener("click", () => { saveSettings(); hideError(); });
    $("#providerSel").addEventListener("change", e => {
      if (!e.target.value) return;
      $("#baseUrl").value = e.target.value;
      saveSettings();          /* a base url is low-stakes: apply immediately */
      hideError();
    });
    $("#wipeSettings").addEventListener("click", () => {
      settings.clear(); $("#apiKey").value = ""; fillSettings();
      $("#keyStatus").innerHTML = '<span class="dot"></span>no key stored';
    });

    $("#gradeBtn").addEventListener("click", async () => {
      hideError();
      const rubric = currentRubric();
      if (!rubric.items.length) { showError("the selected rubric has no checks"); return; }
      const submission = $("#submission").value;
      const btn = $("#gradeBtn");
      btn.disabled = true; btn.textContent = "grading…";
      try {
        const raw = await callModel(rubric.items, submission);
        state.rawResponse = raw; state.demo = false;
        fillVerdicts(parseModelResponse(raw, rubric.items));
      } catch (e) { showError(e.message); }
      btn.disabled = false; btn.textContent = "grade with model";
    });

    $("#demoBtn").addEventListener("click", () => {
      hideError();
      state.rawResponse = ""; state.demo = true;
      try { fillVerdicts(parseModelResponse(DEMO_RESPONSE, currentRubric().items)); }
      catch (e) { showError(e.message); }
    });

    $("#exportJson").addEventListener("click", () => exportAudit("json"));
    $("#exportMd").addEventListener("click", () => exportAudit("md"));

    renderRubricHead();
    renderResults();
  });

  function renderRubricHead() {
    const r = currentRubric();
    $("#rubricName").textContent = r.name;
    $("#rubricNote").textContent = r.note || "";
  }
})();
