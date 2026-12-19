/* ============================================================================
   Daily Lingo — local-ai.js  (on-device AI tutor)
   Matches index.html v6 exactly: exposes window.DailyLingoLocalAI with
   isSupported / isReady / load(onProgress) / chat(messages) / unload.

   Mobile fixes baked in here:
   1. Fast, clean failure — load() rejects with "NO_GPU" immediately when
      WebGPU or HTTPS is missing (iOS Safari, plain-HTTP phone tunnels), so
      index.html drops to Demo mode instead of hanging on a spinner.
   2. Small-screen reply budget — on <=700px viewports the token cap, sentence
      cap and word cap shrink, so chat bubbles stay short and the flex chat
      area (index.html CSS: .modal[data-kind="ai"] .modal-body) scrolls instead
      of overflowing the viewport.
   3. Bounded context — history, per-turn and per-input char caps keep memory
      and latency low on phones.
   NOTE: the modal *layout* fix (flex column + 100svh) lives in index.html CSS;
   this file only keeps the content small enough for that layout to work.
   ========================================================================== */
(function () {
  "use strict";

  var NL = String.fromCharCode(10);
  var MODEL_ID = "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";
  var CDNS = [
    "https://esm.run/@mlc-ai/web-llm@0.2.89",
    "https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm"
  ];
  var STATE_KEYS = ["dailylingo.v6", "dailylingo.v5", "dailylingo.v2"];
  var MAX_HISTORY = 6;
  var MAX_TURN_CHARS = 400;
  var MAX_INPUT_CHARS = 1200;

  var LEVEL_ALIAS = {
    zh: { hsk1: "hsk1", hsk2: "hsk1", hsk3: "hsk3", hsk4: "hsk3", hsk5: "hsk5", hsk6: "hsk5", hsk7: "hsk5", hsk8: "hsk5", hsk9: "hsk5" },
    en: { a1: "a1", a2: "a1", b1: "b1", b2: "b1", c1: "c1", c2: "c1" }
  };
  var LEVELS = {
    zh: {
      hsk1: { label: "HSK 1", cefr: "A1", tier: "beginner", vocab: 150, sentences: 2, words: 20 },
      hsk3: { label: "HSK 3", cefr: "A2", tier: "elementary", vocab: 600, sentences: 3, words: 36 },
      hsk5: { label: "HSK 5", cefr: "B1", tier: "intermediate", vocab: 2500, sentences: 4, words: 58 }
    },
    en: {
      a1: { label: "CEFR A1", cefr: "A1", tier: "beginner", vocab: 500, sentences: 2, words: 20 },
      b1: { label: "CEFR B1", cefr: "B1", tier: "elementary", vocab: 2500, sentences: 3, words: 38 },
      c1: { label: "CEFR C1", cefr: "C1", tier: "intermediate", vocab: 8000, sentences: 4, words: 62 }
    }
  };

  var engine = null, loading = null, overrides = null;

  function isSmallScreen() {
    try { return !!(window.matchMedia && window.matchMedia("(max-width:700px)").matches); }
    catch (e) { return false; }
  }
  function langName(c) {
    var n = { en: "English", zh: "Chinese", ar: "Arabic", es: "Spanish", fr: "French", de: "German", ja: "Japanese", ko: "Korean" };
    return n[c] || c || "English";
  }
  function levelAlias(target, lv) {
    var m = LEVEL_ALIAS[target] || {};
    if (m[lv]) return m[lv];
    var t = LEVELS[target];
    if (t && t[lv]) return lv;
    return target === "zh" ? "hsk1" : "a1";
  }
  function readState() {
    for (var i = 0; i < STATE_KEYS.length; i++) {
      try {
        var raw = window.localStorage.getItem(STATE_KEYS[i]);
        if (!raw) continue;
        var obj = JSON.parse(raw);
        if (obj && typeof obj === "object") return obj;
      } catch (e) { /* try next key */ }
    }
    return null;
  }
  function countWords(p, target) {
    var k = p && p.known, n = 0, id;
    if (k && typeof k === "object" && !Array.isArray(k)) {
      for (id in k) {
        if (!Object.prototype.hasOwnProperty.call(k, id)) continue;
        var zhL = /^hsk/i.test(id), enL = /^(a|b|c)[0-9]/i.test(id);
        if ((target === "zh" && zhL) || (target === "en" && enL)) n += (k[id] || []).length;
      }
      return n;
    }
    if (Array.isArray(k)) return k.length;
    return (p && p.words) || 0;
  }
  function unitsDone(p) {
    if (!p) return 0;
    if (Array.isArray(p.completed)) return p.completed.length;
    return p.sessions || 0;
  }
  function buildContext() {
    var s = readState() || {};
    if (overrides) { for (var k in overrides) { if (overrides[k] != null) s[k] = overrides[k]; } }
    var target = s.target === "en" ? "en" : "zh";
    var ui = s.ui === "zh" ? "zh" : "en";
    var table = LEVELS[target];
    var lv = table[levelAlias(target, s.level)] || table.hsk1 || table.a1;
    var levelKey = String(s.level || "");
    var levelLabel = target === "zh" && /^hsk[1-9]$/i.test(levelKey)
      ? "HSK " + levelKey.slice(3)
      : (target === "en" && /^[abc][12]$/i.test(levelKey)
        ? "CEFR " + levelKey.toUpperCase()
        : lv.label);
    var p = s.progress || {};
    var done = unitsDone(p);
    var words = countWords(p, target);
    var tier = lv.tier;
    if (tier === "beginner" && done >= 4 && words >= 60) tier = "elementary";
    var small = isSmallScreen();
    return {
      target: target, targetName: langName(target),
      ui: ui, uiName: langName(ui),
      levelLabel: levelLabel, tier: tier, vocab: lv.vocab,
      maxSentences: Math.min(tier === "beginner" ? 2 : lv.sentences, small ? 3 : 99),
      maxWords: Math.round((tier === "beginner" ? 20 : lv.words) * (small ? 0.8 : 1)),
      script: s.script === "traditional" ? "Traditional" : "Simplified",
      roman: s.roman !== false,
      streak: p.streak || 0,
      words: words,
      unitsDone: done,
      minutesToday: p.minutes || 0,
      goal: s.goal || s.session || 10,
      small: small
    };
  }
  function systemPrompt(c, mode) {
    if (mode === "translate") {
      return "Translate the user's text into " + langName(c.target) +
        ". Output only the translation, nothing else. Preserve meaning, tone and line breaks." +
        " If it is already in that language, return it unchanged.";
    }
    var script = c.target === "zh"
      ? ("Write Chinese in " + c.script + " characters. " + (c.roman ? "Put pinyin in brackets only for a word above their level." : "No pinyin."))
      : "Write natural English.";
    var gloss = c.tier === "beginner"
      ? ("After each " + c.targetName + " sentence add a short " + c.uiName + " gloss in parentheses.")
      : (c.tier === "elementary" ? ("Gloss in " + c.uiName + " only for words above " + c.levelLabel + ".") : "No glosses.");
    return [
      "You are Daily Lingo, a patient conversation partner and tutor. The app was made by Ayano, an independent developer, and you run as a Qwen 2.5 model entirely on the user's device. If asked who made the app, say Ayano; if asked which model you are, answer honestly. Your only job is language practice: chatting so the learner can test their progress, plus vocabulary, grammar and translation help.",
      "Learner: studying " + c.targetName + " at " + c.levelLabel + ". Explain in " + c.uiName + ".",
      "Their progress: " + c.unitsDone + " sessions finished, " + c.words + " words marked known, " + c.streak + "-day streak.",
      "Match this level exactly. Use only high-frequency " + c.levelLabel + " vocabulary and simple grammar. Never idioms, never academic or literary wording. Do not speak to them like a fluent speaker.",
      script,
      gloss,
      "Reply in at most " + c.maxSentences + " short sentences and under " + c.maxWords + " words of " + c.targetName + ".",
      "React to what they wrote, then end with exactly one simple question in " + c.targetName + " so they can keep practising.",
      "If they made a mistake, add one line in " + c.uiName + " starting with the word Tip: and fix only one thing. No mistake, no tip.",
      "Answer only what was asked. A one-word message gets a one-line reply. Plain text, no lists, no headings, no preamble."
    ].join(NL);
  }
  function budget(c, mode, text) {
    var len = (text || "").length;
    if (mode === "translate") {
      return { temperature: 0.1, max_tokens: Math.max(64, Math.min(c.small ? 256 : 320, Math.ceil(len / 2) + 40)), frequency_penalty: 0, presence_penalty: 0 };
    }
    var base = c.tier === "beginner" ? 170 : (c.tier === "elementary" ? 210 : 250);
    if (len < 12) base = Math.round(base * 0.7);
    if (c.small) base = Math.round(base * 0.8);
    return { temperature: 0.4, max_tokens: Math.min(c.small ? 220 : 300, base), frequency_penalty: 0.25, presence_penalty: 0.2 };
  }
  function detectMode(msgs) {
    for (var i = 0; i < msgs.length; i++) {
      if (msgs[i] && msgs[i].role === "system" && /translat/i.test(msgs[i].content || "")) return "translate";
    }
    return "practice";
  }
  function clean(text) {
    var s = String(text == null ? "" : text);
    s = s.replace(/<\s*think\s*>[\s\S]*?<\s*\/\s*think\s*>/gi, "");
    s = s.replace(/<\s*think\s*>[\s\S]*$/gi, "");
    s = s.replace(/<\s*\/?\s*think\s*>/gi, "");
    s = s.replace(/^\s*(Tutor|Assistant|Daily Lingo)\s*:\s*/i, "");
    s = s.replace(/[*_`#]{1,3}/g, "");
    var parts = s.split(NL), out = [], blank = 0, i, line;
    for (i = 0; i < parts.length; i++) {
      line = parts[i].trim();
      if (line === "") { blank++; if (blank <= 1 && out.length) out.push(""); continue; }
      blank = 0; out.push(line);
    }
    return out.join(NL).trim();
  }
  function fallback(c, mode) {
    if (mode === "translate") return "";
    if (c.target === "zh") return c.tier === "beginner" ? "你好！你好吗？(Hello! How are you?)" : "你好！今天你想聊什么？";
    return c.tier === "beginner" ? "Hi! How are you?" : "Hi! What would you like to talk about today?";
  }
  function normTurns(incoming) {
    var turns = incoming.filter(function (x) { return x && (x.role === "user" || x.role === "assistant") && x.content; })
      .slice(-MAX_HISTORY)
      .map(function (x, index, list) {
        var maxChars = index === list.length - 1 && x.role === "user" ? MAX_INPUT_CHARS : MAX_TURN_CHARS;
        return { role: x.role, content: String(x.content).slice(0, maxChars) };
      });
    if (!turns.length || turns[turns.length - 1].role !== "user") turns.push({ role: "user", content: "Hello" });
    turns[turns.length - 1].content = turns[turns.length - 1].content.slice(0, MAX_INPUT_CHARS);
    return turns;
  }
  function composeMessages(incoming, c, mode, ctxNote) {
    var sysMsg = null, i, m;
    for (i = 0; i < incoming.length; i++) {
      m = incoming[i];
      if (m && m.role === "system" && m.content) { sysMsg = m; break; }
    }
    var sys = sysMsg ? String(sysMsg.content) : systemPrompt(c, mode);
    return [{ role: "system", content: sys + NL + ctxNote }].concat(normTurns(incoming));
  }
  function isSupported() { return !!(navigator.gpu && window.isSecureContext); }
  function importWebLLM(i) {
    i = i || 0;
    return import(CDNS[i]).catch(function (e) {
      if (i + 1 < CDNS.length) return importWebLLM(i + 1);
      throw e;
    });
  }
  function load(onProgress) {
    if (engine) return Promise.resolve(engine);
    if (loading) return loading;
    if (!isSupported()) return Promise.reject(new Error("NO_GPU"));
    loading = importWebLLM(0).then(function (webllm) {
      return webllm.CreateMLCEngine(MODEL_ID, {
        initProgressCallback: function (p) { if (typeof onProgress === "function") onProgress(p || {}); }
      });
    }).then(function (e) { engine = e; loading = null; return engine; })
      .catch(function (e) { loading = null; throw e; });
    return loading;
  }
  function chat(messages, opts) {
    if (!engine) return Promise.reject(new Error("Load the local model first."));
    opts = opts || {};
    var incoming = Array.isArray(messages) ? messages : [];
    var mode = opts.mode || detectMode(incoming);
    var c = buildContext();
    var turns = normTurns(incoming);
    var b = budget(c, mode, turns[turns.length - 1].content);
    var ctxNote = "[Learner context: studying " + c.targetName + " at " + c.levelLabel + ", " +
      c.words + " words known, " + c.unitsDone + " sessions, " + c.streak + "-day streak. Explain in " + c.uiName +
      ". Keep every reply short enough to read on a phone.]";
    return engine.chat.completions.create({
      messages: composeMessages(incoming, c, mode, ctxNote),
      temperature: opts.temperature != null ? opts.temperature : b.temperature,
      top_p: 0.9,
      max_tokens: opts.max_tokens != null ? Math.min(320, opts.max_tokens) : b.max_tokens,
      frequency_penalty: b.frequency_penalty,
      presence_penalty: b.presence_penalty,
      stop: [NL + "User:", NL + "Learner:", NL + "Student:", NL + "Tutor:", NL + "Assistant:"],
      n: 1,
      stream: false
    }).then(function (r) {
      var raw = (r && r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content) || "";
      return clean(raw) || fallback(c, mode);
    });
  }
  function unload() {
    if (!engine) return Promise.resolve();
    var cur = engine; engine = null;
    try { return Promise.resolve(cur.unload ? cur.unload() : undefined); } catch (e) { return Promise.resolve(); }
  }

  window.DailyLingoLocalAI = {
    modelId: MODEL_ID,
    approximateDownload: "1.1 GB",
    isSupported: isSupported,
    isReady: function () { return !!engine; },
    isLoading: function () { return !!loading; },
    load: load,
    chat: chat,
    unload: unload,
    context: buildContext,
    setContext: function (p) { overrides = p || null; return buildContext(); },
    clearContext: function () { overrides = null; },
    compose: function (msgs, o) {
      return composeMessages(msgs || [], buildContext(), (o && o.mode) || detectMode(msgs || []), "[Learner context for the local tutor]");
    }
  };
})();