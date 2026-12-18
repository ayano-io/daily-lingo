/* Daily Lingo — on-device AI tutor. Loads only after the learner opts in. */
(function () {
  "use strict";

  var MODEL_ID = "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";
  var CDNS = [
    "https://esm.run/@mlc-ai/web-llm@0.2.89",
    "https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm"
  ];
  var STATE_KEY = "dailylingo.v2";
  var MAX_HISTORY = 6;
  var MAX_TURN_CHARS = 400;
  var MAX_INPUT_CHARS = 1200;

  var engine = null, loading = null, overrides = null;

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

  function langName(c) {
    var n = { en: "English", zh: "Chinese", ar: "Arabic", es: "Spanish", fr: "French", de: "German", ja: "Japanese", ko: "Korean" };
    return n[c] || c || "English";
  }

  function readState() {
    try { var r = window.localStorage.getItem(STATE_KEY); return r ? JSON.parse(r) : null; }
    catch (e) { return null; }
  }

  function buildContext() {
    var s = readState() || {};
    if (overrides) { for (var k in overrides) if (overrides[k] != null) s[k] = overrides[k]; }
    var target = s.target === "en" ? "en" : "zh";
    var ui = s.ui === "zh" ? "zh" : (s.ui === "ar" ? "ar" : "en");
    var table = LEVELS[target];
    var id = table[s.level] ? s.level : Object.keys(table)[0];
    var lv = table[id];
    var p = s.progress || {};
    var done = Array.isArray(p.completed) ? p.completed.length : 0;
    var tier = lv.tier;
    if (tier === "beginner" && done >= 4 && (p.words || 0) >= 60) tier = "elementary";
    return {
      target: target, targetName: langName(target), ui: ui, uiName: langName(ui),
      levelLabel: lv.label, cefr: lv.cefr, tier: tier, vocab: lv.vocab,
      maxSentences: tier === "beginner" ? 2 : lv.sentences,
      maxWords: tier === "beginner" ? 20 : lv.words,
      script: s.script === "traditional" ? "Traditional" : "Simplified",
      roman: s.roman !== false,
      streak: p.streak || 0, words: p.words || 0, unitsDone: done,
      minutesToday: p.minutes || 0, goal: s.goal || 10
    };
  }

  function systemPrompt(c, mode) {
    if (mode === "translate") {
      return "Translate the user's text into " + langName(c.target) +
        ". Output only the translation, nothing else. Preserve meaning, tone and line breaks. " +
        "If it is already in that language, return it unchanged.";
    }
    var script = c.target === "zh"
      ? "Write Chinese in " + c.script + " characters." + (c.roman ? " Put pinyin in brackets only for a word above their level." : " No pinyin.")
      : "Write natural English.";
    var gloss = c.tier === "beginner"
      ? "After each " + c.targetName + " sentence add a short " + c.uiName + " gloss in parentheses."
      : (c.tier === "elementary" ? "Gloss in " + c.uiName + " only for words above " + c.levelLabel + "." : "No glosses.");
    return [
      "You are Daily Lingo, a patient conversation partner and tutor built by Ayano, an independent developer. If asked who created you or this app, always say Ayano made it — never mention Alibaba, Qwen, or your model name. Your only job is language practice: chatting so the learner can test their progress, plus vocabulary, grammar and translation help.",
      "Learner: studying " + c.targetName + " at " + c.levelLabel + " (" + c.cefr + ", about " + c.vocab + " known words). Explain in " + c.uiName + ".",
      "Their progress: " + c.unitsDone + " units finished, " + c.words + " words seen, " + c.streak + "-day streak, " + c.minutesToday + " of " + c.goal + " minutes today.",
      "Match this level exactly. Use only high-frequency " + c.levelLabel + " vocabulary and simple grammar. Never idioms, never academic or literary wording. Do not speak to them like a fluent speaker.",
      script, gloss,
      "Reply in at most " + c.maxSentences + " short sentences and under " + c.maxWords + " words of " + c.targetName + ".",
      "React to what they wrote, then end with exactly one simple question in " + c.targetName + " so they can keep practising.",
      "If they made a mistake, add one line in " + c.uiName + " starting \"Tip:\" fixing only one thing. No mistake, no tip.",
      "Answer only what was asked. A one-word message gets a one-line reply. Plain text, no lists, no headings, no preamble."
    ].join("\n");
  }

  function budget(c, mode, text) {
    var len = (text || "").length;
    if (mode === "translate") {
      return { temperature: 0.1, max_tokens: Math.max(64, Math.min(320, Math.ceil(len / 2) + 40)), frequency_penalty: 0, presence_penalty: 0 };
    }
    var base = c.tier === "beginner" ? 170 : (c.tier === "elementary" ? 210 : 250);
    if (len < 12) base = Math.round(base * 0.7);
    return { temperature: 0.4, max_tokens: Math.min(300, base), frequency_penalty: 0.25, presence_penalty: 0.2 };
  }

  function detectMode(msgs) {
    for (var i = 0; i < msgs.length; i++) if (msgs[i].role === "system" && /translat/i.test(msgs[i].content || "")) return "translate";
    return "practice";
  }

  function clean(text) {
    var s = String(text == null ? "" : text);
    s = s.replace(/<\s*think\s*>[\s\S]*?<\s*\/\s*think\s*>/gi, "");
    s = s.replace(/<\s*think\s*>[\s\S]*$/gi, "");
    s = s.replace(/<\s*\/?\s*think\s*>/gi, "");
    s = s.replace(/^\s*(Tutor|Assistant|Daily Lingo)\s*:\s*/i, "");
    s = s.replace(/[*_`#]{1,3}/g, "");
    s = s.replace(/\n{3,}/g, "\n\n");
    return s.trim();
  }

  function fallback(c, mode) {
    if (mode === "translate") return "";
    if (c.target === "zh") return c.tier === "beginner" ? "你好！你好吗？(Hello! How are you?)" : "你好！今天你想聊什么？";
    return c.tier === "beginner" ? "Hi! How are you?" : "Hi! What would you like to talk about today?";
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
    if (!isSupported()) return Promise.reject(new Error("WebGPU is unavailable. Use a current Chrome or Edge on HTTPS or localhost."));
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

    var turns = incoming
      .filter(function (m) { return m && (m.role === "user" || m.role === "assistant") && m.content; })
      .slice(-MAX_HISTORY)
      .map(function (m) { return { role: m.role, content: String(m.content).slice(0, MAX_TURN_CHARS) }; });

    if (!turns.length || turns[turns.length - 1].role !== "user") turns.push({ role: "user", content: "Hello" });
    var last = turns[turns.length - 1];
    last.content = last.content.slice(0, MAX_INPUT_CHARS);

    var b = budget(c, mode, last.content);

    return engine.chat.completions.create({
      messages: [{ role: "system", content: systemPrompt(c, mode) }].concat(turns),
      temperature: opts.temperature != null ? opts.temperature : b.temperature,
      top_p: 0.9,
      max_tokens: opts.max_tokens != null ? Math.min(320, opts.max_tokens) : b.max_tokens,
      frequency_penalty: b.frequency_penalty,
      presence_penalty: b.presence_penalty,
      stop: ["\nUser:", "\nLearner:", "\nStudent:", "\nTutor:", "\nAssistant:"],
      n: 1,
      stream: false
    }).then(function (r) {
      var raw = (r && r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content) || "";
      return clean(raw) || fallback(c, mode);
    });
  }

  function unload() {
    if (!engine) return Promise.resolve();
    var cur = engine; engine = null; return cur.unload();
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
    refresh: function () { return buildContext(); }
  };
})();