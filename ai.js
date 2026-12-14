/* Gemini bridge for Jai's tools.
   The tools were built for claude.ai, where they ask Claude through claude.use("sample").
   Here, outside claude.ai, this file answers the same calls with Google's free Gemini API,
   so the tools keep working when Claude usage runs out.
   Your Gemini key is kept only in this browser (localStorage). It is never in this code. */
(function () {
  if (window.claude && window.claude.use) return; // on claude.ai the real thing is there

  const KEY = "gemini_key", MODEL = "gemini_model_cache";
  const API = "https://generativelanguage.googleapis.com/v1beta";
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  /* ---------- small UI: key button, key dialog, toast ---------- */
  const css = `
  .gk-btn{position:fixed;right:12px;bottom:12px;z-index:2147483000;font:600 13px/1 Inter,system-ui,sans-serif;padding:9px 12px;border-radius:999px;border:1px solid #d0d5dd;background:#fff;color:#111;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.12)}
  .gk-btn[data-on="1"]::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:#16a34a;margin-right:6px;vertical-align:1px}
  .gk-btn[data-on="0"]::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:#dc2626;margin-right:6px;vertical-align:1px}
  .gk-ov{position:fixed;inset:0;z-index:2147483001;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px}
  .gk-box{background:#fff;color:#111;max-width:420px;width:100%;border-radius:14px;padding:20px;font:15px/1.45 Inter,system-ui,sans-serif}
  .gk-box h3{margin:0 0 6px;font-size:18px}
  .gk-box p{margin:0 0 12px;color:#444}
  .gk-box a{color:#1a56db}
  .gk-box input{width:100%;box-sizing:border-box;font:15px monospace;padding:10px;border:1px solid #ccc;border-radius:8px;margin-bottom:12px}
  .gk-row{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
  .gk-row button{font:600 14px Inter,system-ui,sans-serif;padding:9px 16px;border-radius:999px;border:1px solid #ccc;background:#fff;color:#111;cursor:pointer}
  .gk-row button.p{background:#111;color:#fff;border-color:#111}
  .gk-toast{position:fixed;left:50%;bottom:60px;transform:translateX(-50%);z-index:2147483002;max-width:min(92vw,460px);background:#111;color:#fff;font:14px/1.4 Inter,system-ui,sans-serif;padding:10px 14px;border-radius:10px;box-shadow:0 4px 20px rgba(0,0,0,.3)}`;
  let btn;
  function mountUI() {
    if (btn) return;
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    btn = document.createElement("button");
    btn.className = "gk-btn"; btn.type = "button";
    btn.onclick = () => askKey();
    document.body.appendChild(btn);
    paint();
  }
  function paint() {
    if (!btn) return;
    const on = !!store.get(KEY);
    btn.dataset.on = on ? "1" : "0";
    btn.textContent = on ? "Gemini AI on" : "Add Gemini key";
  }
  function toast(msg) {
    if (!document.body) return;
    const t = document.createElement("div"); t.className = "gk-toast"; t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 6000);
  }
  let asking = null;
  function askKey() {
    if (asking) return asking;
    asking = new Promise(resolve => {
      const ov = document.createElement("div"); ov.className = "gk-ov";
      ov.innerHTML = `<div class="gk-box" role="dialog" aria-modal="true" aria-label="Gemini key">
        <h3>Gemini key</h3>
        <p>The AI here runs on Google's free Gemini API, not your Claude usage. Get a free key at
        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>
        (Create API key), then paste it below. It stays saved in this browser only.</p>
        <input type="password" autocomplete="off" spellcheck="false" placeholder="Paste your key">
        <div class="gk-row"><button type="button" class="r">Remove key</button><button type="button" class="c">Cancel</button><button type="button" class="p">Save</button></div></div>`;
      document.body.appendChild(ov);
      const inp = ov.querySelector("input"); inp.value = store.get(KEY) || ""; inp.focus();
      const done = v => { ov.remove(); asking = null; paint(); resolve(v); };
      ov.querySelector(".p").onclick = () => { const v = inp.value.trim(); if (v) { store.set(KEY, v); store.del(MODEL); } done(v || store.get(KEY)); };
      ov.querySelector(".c").onclick = () => done(store.get(KEY));
      ov.querySelector(".r").onclick = () => { store.del(KEY); store.del(MODEL); done(null); };
      inp.onkeydown = e => { if (e.key === "Enter") ov.querySelector(".p").click(); if (e.key === "Escape") ov.querySelector(".c").click(); };
    });
    return asking;
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountUI); else mountUI();

  /* ---------- picking a free Gemini model ---------- */
  function rank(name) {
    // newest Flash first, then Flash-Lite; skip image, audio, live and preview models
    const m = name.match(/^gemini-(\d+(?:\.\d+)?)-flash(-lite)?$/);
    if (name === "gemini-flash-latest") return 1000;
    if (name === "gemini-flash-lite-latest") return 500;
    if (!m) return -1;
    return parseFloat(m[1]) * 10 + (m[2] ? 0 : 100);
  }
  async function models(key) {
    try {
      const c = JSON.parse(store.get(MODEL) || "null");
      if (c && c.t > Date.now() - 864e5 && c.list && c.list.length) return c.list;
    } catch (e) {}
    let list = [];
    try {
      const r = await fetch(`${API}/models?pageSize=200`, { headers: { "x-goog-api-key": key } });
      if (r.status === 400 || r.status === 401 || r.status === 403) throw keyErr();
      const j = await r.json();
      list = (j.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
        .map(m => m.name.replace(/^models\//, ""))
        .filter(n => rank(n) >= 0)
        .sort((a, b) => rank(b) - rank(a));
    } catch (e) { if (e && e.code === "gemini_key") throw e; }
    if (!list.length) list = ["gemini-flash-latest", "gemini-2.5-flash", "gemini-flash-lite-latest"];
    store.set(MODEL, JSON.stringify({ t: Date.now(), list }));
    return list;
  }
  const busyUntil = {}; // model -> time its free quota came back full
  function keyErr() {
    const e = new Error("Your Gemini key didn't work. Tap 'Gemini AI on' at the bottom right and paste it again.");
    e.code = "gemini_key"; return e;
  }

  /* ---------- the sample() the tools expect ---------- */
  function blobToB64(b) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(b); });
  }
  async function toContents(input, images) {
    const turns = typeof input === "string" ? [{ role: "user", content: input }] : input;
    const contents = turns.map(t => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: String(t.content) }] }));
    if (images && images.length) {
      const last = contents[contents.length - 1];
      for (const b of images) last.parts.unshift({ inline_data: { mime_type: b.type || "image/jpeg", data: await blobToB64(b) } });
    }
    return contents;
  }
  async function call(input, opts, wantJson) {
    opts = opts || {};
    let key = store.get(KEY);
    if (!key) key = await askKey();
    if (!key) { const e = new Error("Add your free Gemini key first (button at the bottom right)."); e.code = "gemini_key"; toast(e.message); throw e; }
    const contents = await toContents(input, opts.images);
    const body = { contents, generationConfig: { temperature: 1 } };
    if (wantJson) body.generationConfig.responseMimeType = "application/json";
    const list = await models(key);
    let lastErr = null;
    for (const model of list) {
      if (busyUntil[model] && busyUntil[model] > Date.now()) continue;
      let r;
      try {
        r = await fetch(`${API}/models/${model}:generateContent`, {
          method: "POST", signal: opts.signal,
          headers: { "content-type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify(body)
        });
      } catch (e) {
        if (e && e.name === "AbortError") { const x = new Error("Stopped."); x.code = "cancelled"; throw x; }
        lastErr = e; continue;
      }
      if (r.ok) {
        const j = await r.json();
        const cand = (j.candidates || [])[0];
        const text = cand && cand.content ? (cand.content.parts || []).map(p => p.text || "").join("") : "";
        if (!text) {
          const e = new Error("Gemini sent nothing back for this one. Try again or reword it.");
          e.code = (j.promptFeedback && j.promptFeedback.blockReason) ? "refused" : "empty_completion";
          lastErr = e; continue;
        }
        if (opts.onText) try { opts.onText({ text, delta: text }); } catch (e) {}
        return { text, truncated: cand.finishReason === "MAX_TOKENS", modelApplied: model };
      }
      let msg = ""; try { msg = ((await r.json()).error || {}).message || ""; } catch (e) {}
      if (r.status === 400 && /api key/i.test(msg) || r.status === 401) { store.del(MODEL); toast(keyErr().message); throw keyErr(); }
      if (r.status === 429) { busyUntil[model] = Date.now() + 60e3; lastErr = Object.assign(new Error("rate"), { code: "rate_limited" }); continue; }
      lastErr = Object.assign(new Error(msg || ("Gemini error " + r.status)), { code: "gemini_error" });
      // 403/404: this model isn't open to this key, try the next one
    }
    if (lastErr && lastErr.code === "rate_limited") {
      lastErr.message = "Gemini's free limit is used up for now. Wait a minute, or try again later today.";
    }
    const e = lastErr || Object.assign(new Error("Gemini didn't answer. Try again."), { code: "gemini_error" });
    toast(e.message);
    throw e;
  }
  function parseJson(text) {
    try { return JSON.parse(text); } catch (e) {}
    const m = text.match(/```(?:json)?\s*([\s\S]*?)```/) || text.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
    if (m) { try { return JSON.parse(m[1]); } catch (e) {} }
    const x = new Error("The answer came back in the wrong format. Try again."); x.code = "invalid_json"; throw x;
  }
  const sample = (input, opts) => call(input, opts, false);
  sample.json = async (input, opts) => parseJson((await call(input, opts, true)).text);
  sample.limits = async () => ({ images: true });

  /* ---------- downloads.save() the tools expect ---------- */
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = filename || "download";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60e3);
      return { ok: true };
    }
  };

  const caps = { sample, downloads };
  window.claude = { use: name => Promise.resolve(caps[name] || null) };
})();
