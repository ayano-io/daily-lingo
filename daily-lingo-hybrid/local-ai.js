/* ============================================================================
   Daily Lingo — local-ai.js   (on-device AI tutor, mobile-aware)

   WHY IT FAILED ON MOBILE BEFORE
   1. This file did not parse. "& &" instead of "&&", literal line breaks inside
      regex/strings, and unescaped quotes inside "Tip: " threw a SyntaxError, so
      window.DailyLingoLocalAI was never created.
   2. Every string literal had a trailing space ("hsk1 ", "dailylingo.v6 ",
      "Qwen2.5-1.5B-Instruct-q4f16_1-MLC "). Model lookup failed, localStorage
      keys never matched, and LEVELS[target][id] returned undefined -> crash.
   3. navigator.gpu existing is not enough. Many phones expose it but return a
      null adapter. load() now probes the adapter for real.
   4. Plain-HTTP LAN URLs (http://192.168.x.x:8000) are NOT a secure context, so
      WebGPU is refused. Only localhost, 127.0.0.1 or HTTPS qualify.
   5. The 1.5B model needs more GPU memory than most phones allow. Small screens
      now load the 0.5B model instead, with a tighter token budget.

   Unsupported devices reject with a message containing "WebGPU", which is the
   signal index.html already listens for to switch cleanly into Demo mode.
   ========================================================================== */
(function () {
  "use strict";

  var NL = String.fromCharCode(10);

  var MODEL_DESKTOP = "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";
  var MODEL_MOBILE = "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";

  var CDNS = [
    "https://esm.run/@mlc-ai/web-llm@0.2.89",
    "https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm"
  ];

  var STATE_KEYS = ["dailylingo.v6", "dailylingo.v5", "dailylingo.v2"];

  var MAX_HISTORY = 6;
  var MAX_TURN_CHARS = 400;
  var MAX_INPUT_CHARS = 1200;

  var LEVEL_ALIAS = {
    zh: {
      hsk1: "hsk1", hsk2: "hsk1", hsk3: "hsk3", hsk4: "hsk3",
      hsk5: "hsk5", hsk6: "hsk5", hsk7: "hsk5", hsk8: "hsk5", hsk9: "hsk5"
    },
    en: { a1: "a1", a2: "a1", b1: "b1", b2: "b1", c1: "c1", c2: "c1" },
    fr: { fra1: "fra1", fra2: "fra2", frb1: "frb1", frb2: "frb2", frc1: "frc1", frc2: "frc2" }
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
    },
    fr: {
      fra1: { label: "CEFR A1", cefr: "A1", tier: "beginner", vocab: 1196, sentences: 2, words: 20 },
      fra2: { label: "CEFR A2", cefr: "A2", tier: "elementary", vocab: 674, sentences: 3, words: 30 },
      frb1: { label: "CEFR B1", cefr: "B1", tier: "elementary", vocab: 1718, sentences: 3, words: 38 },
      frb2: { label: "CEFR B2", cefr: "B2", tier: "intermediate", vocab: 4971, sentences: 4, words: 50 },
      frc1: { label: "CEFR C1", cefr: "C1", tier: "intermediate", vocab: 3133, sentences: 4, words: 62 },
      frc2: { label: "CEFR C2", cefr: "C2", tier: "intermediate", vocab: 2290, sentences: 4, words: 62 }
    }
  };

  var engine = null;
  var loading = null;
  var overrides = null;
  var activeModel = null;
  var lastError = null;
  var adapterInfo = null;

  /* ---------- environment ---------- */

  function isSmallScreen() {
    try {
      return !!(window.matchMedia && window.matchMedia("(max-width:820px)").matches);
    } catch (e) { return false; }
  }

  function isTouchDevice() {
    try {
      return ("ontouchstart" in window) ||
        (navigator.maxTouchPoints > 0) ||
        /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
    } catch (e) { return false; }
  }

  function deviceMemory() {
    var m = navigator.deviceMemory;
    return (typeof m === "number" && m > 0) ? m : null;
  }

  function isMobile() { return isSmallScreen() || isTouchDevice(); }

  function preferredModel() {
    var mem = deviceMemory();
    if (isMobile()) return MODEL_MOBILE;
    if (mem !== null && mem <= 4) return MODEL_MOBILE;
    return MODEL_DESKTOP;
  }

  function hasWebGPU() { return !!navigator.gpu; }

  function isSecure() { return window.isSecureContext === true; }

  function isSupported() { return hasWebGPU() && isSecure(); }

  function secureHint() {
    var host = "";
    try { host = location.hostname || ""; } catch (e) {}
    var local = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
    if (isSecure()) return "";
    if (local) return "";
    return " This page is not a secure context. Open it over HTTPS, or use localhost instead of a LAN IP address.";
  }

  function unsupportedMessage() {
    if (!hasWebGPU() && !isSecure()) {
      return "WebGPU is unavailable here: this browser has no WebGPU and the page is not a secure context." + secureHint();
    }
    if (!hasWebGPU()) {
      return "WebGPU is unavailable in this browser. On iPhone and iPad it needs Safari 26 or newer with Low Power Mode off; on Android it needs a recent Chrome with a supported GPU.";
    }
    return "WebGPU is blocked because the page is not a secure context." + secureHint();
  }

  function diagnose() {
    if (!isSecure()) {
      return {
        ok: false, code: "INSECURE",
        reason: "Not a secure context.",
        hint: "Serve over HTTPS, or open http://localhost:8000 on the device itself. A LAN IP like http://192.168.1.5:8000 will not enable WebGPU."
      };
    }
    if (!hasWebGPU()) {
      return {
        ok: false, code: "NO_WEBGPU",
        reason: "This browser exposes no navigator.gpu.",
        hint: "iOS: Safari 26+, Low Power Mode off. Android: current Chrome, supported GPU. Otherwise Demo mode is used."
      };
    }
    if (adapterInfo === false) {
      return {
        ok: false, code: "NO_ADAPTER",
        reason: "WebGPU is present but the GPU adapter was refused.",
        hint: "The device or driver is blocklisted, or memory is too low. Demo mode is used."
      };
    }
    return {
      ok: true, code: "OK",
      reason: "WebGPU available.",
      hint: "Model for this device: " + preferredModel()
    };
  }

  async function probe() {
    if (!isSupported()) { adapterInfo = false; return false; }
    try {
      var adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
      if (!adapter) adapter = await navigator.gpu.requestAdapter();
      adapterInfo = !!adapter;
      return adapterInfo;
    } catch (e) {
      adapterInfo = false;
      return false;
    }
  }

  /* ---------- learner context ---------- */

  function langName(c) {
    var n = {
      en: "English", zh: "Chinese", ar: "Arabic", es: "Spanish",
      fr: "French", de: "German", ja: "Japanese", ko: "Korean"
    };
    return n[c] || c || "English";
  }

  function readState() {
    var i, raw, obj;
    for (i = 0; i < STATE_KEYS.length; i++) {
      try {
        raw = window.localStorage.getItem(STATE_KEYS[i]);
        if (!raw) continue;
        obj = JSON.parse(raw);
        if (obj && typeof obj === "object") return obj;
      } catch (e) { /* next key */ }
    }
    return null;
  }

  function levelAlias(target, lv) {
    var map = LEVEL_ALIAS[target] || {};
    var key = String(lv == null ? "" : lv).trim().toLowerCase();
    if (map[key]) return map[key];
    var table = LEVELS[target] || {};
    if (table[key]) return key;
    return target === "zh" ? "hsk1" : target === "fr" ? "fra1" : "a1";
  }

  function countWords(p, target) {
    var k = p && p.known, n = 0, id;
    if (k && typeof k === "object" && !Array.isArray(k)) {
      for (id in k) {
        if (!Object.prototype.hasOwnProperty.call(k, id)) continue;
        var isZh = /^hsk/i.test(id);
        var isEn = /^[abc][12]$/i.test(id);
        var isFr = /^fr[abc][12]$/i.test(id);
        if ((target === "zh" && isZh) || (target === "en" && isEn) || (target === "fr" && isFr)) {
          n += (k[id] || []).length;
        }
      }
      return n;
    }
    if (Array.isArray(k)) return k.length;
    return (p && p.words) || 0;
  }

  function sessionsDone(p) {
    if (!p) return 0;
    if (typeof p.sessions === "number") return p.sessions;
    if (Array.isArray(p.completed)) return p.completed.length;
    return 0;
  }

  function buildContext() {
    var s = readState() || {};
    if (overrides) {
      for (var k in overrides) {
        if (Object.prototype.hasOwnProperty.call(overrides, k) && overrides[k] != null) {
          s[k] = overrides[k];
        }
      }
    }

    var targetValue = String(s.target || "zh").trim();
    var target = targetValue === "en" || targetValue === "fr" ? targetValue : "zh";
    var uiRaw = String(s.ui || "en").trim();
    var ui = (uiRaw === "zh" || uiRaw === "ar" || uiRaw === "fr" || uiRaw === "es") ? uiRaw : "en";

    var table = LEVELS[target];
    var id = levelAlias(target, s.level);
    var lv = table[id] || table[target === "zh" ? "hsk1" : target === "fr" ? "fra1" : "a1"];

    var p = s.progress || {};
    var done = sessionsDone(p);
    var words = countWords(p, target);
    var tier = lv.tier;
    if (tier === "beginner" && done >= 4 && words >= 60) tier = "elementary";

    var small = isMobile();
    var baseSentences = tier === "beginner" ? 2 : lv.sentences;
    var baseWords = tier === "beginner" ? 20 : lv.words;

    var sessionSize = 0;
    if (typeof s.sessionIdx === "number") {
      var steps = [5, 10, 20, 30, 50, 75, 100];
      sessionSize = steps[s.sessionIdx] || 0;
    }
    if (!sessionSize && typeof s.session === "number") sessionSize = s.session;

    return {
      target: target, targetName: langName(target),
      ui: ui, uiName: langName(ui),
      levelLabel: lv.label, cefr: lv.cefr, tier: tier, vocab: lv.vocab,
      maxSentences: small ? Math.min(baseSentences, 3) : baseSentences,
      maxWords: small ? Math.round(baseWords * 0.8) : baseWords,
      script: String(s.script || "").trim() === "traditional" ? "Traditional" : "Simplified",
      roman: s.roman !== false,
      streak: p.streak || 0,
      words: words,
      sessions: done,
      sessionSize: sessionSize || 10,
      mobile: small
    };
  }

  /* ---------- prompting ---------- */

  function systemPrompt(c, mode) {
    if (mode === "translate") {
      return "Translate the user's text into " + c.targetName +
        ". Output only the translation, nothing else. Preserve meaning, tone and line breaks." +
        " If it is already in that language, return it unchanged.";
    }

    var scriptLine = c.target === "zh"
      ? ("Write Chinese in " + c.script + " characters. " +
        (c.roman ? "Put pinyin in brackets only for a word above their level." : "No pinyin."))
      : "Write natural English.";

    var glossLine = c.tier === "beginner"
      ? ("After each " + c.targetName + " sentence add a short " + c.uiName + " gloss in parentheses.")
      : (c.tier === "elementary"
        ? ("Gloss in " + c.uiName + " only for words above " + c.levelLabel + ".")
        : "No glosses.");

    return [
      "You are Daily Lingo, a patient conversation partner and tutor. The app was made by Ayano, an independent developer, and you run as a Qwen 2.5 model entirely on the user's device. If asked who made the app, say Ayano. If asked which model you are, answer honestly.",
      "Learner: studying " + c.targetName + " at " + c.levelLabel + " (" + c.cefr + ", about " + c.vocab + " known words). Explain in " + c.uiName + ".",
      "Their progress: " + c.sessions + " sessions finished, " + c.words + " words marked known, " + c.streak + "-day streak.",
      "Match this level exactly. Use only high-frequency " + c.levelLabel + " vocabulary and simple grammar. No idioms, no academic or literary wording. Do not speak to them like a fluent speaker.",
      scriptLine,
      glossLine,
      "Reply in at most " + c.maxSentences + " short sentences and under " + c.maxWords + " words of " + c.targetName + ".",
      "React to what they wrote, then end with exactly one simple question in " + c.targetName + " so they can keep practising.",
      "If they made a mistake, add one line in " + c.uiName + " that starts with the word Tip: and fixes only one thing. No mistake, no tip.",
      "Answer only what was asked. A one-word message gets a one-line reply. Plain text, no lists, no headings, no preamble."
    ].join(NL);
  }

  function detectMode(msgs) {
    for (var i = 0; i < msgs.length; i++) {
      var m = msgs[i];
      if (m && m.role === "system" && /translat/i.test(String(m.content || ""))) return "translate";
    }
    return "practice";
  }

  function budget(c, mode, text) {
    var len = String(text || "").length;
    if (mode === "translate") {
      return {
        temperature: 0.1,
        max_tokens: Math.max(64, Math.min(c.mobile ? 220 : 320, Math.ceil(len / 2) + 40)),
        frequency_penalty: 0,
        presence_penalty: 0
      };
    }
    var base = c.tier === "beginner" ? 170 : (c.tier === "elementary" ? 210 : 250);
    if (len < 12) base = Math.round(base * 0.7);
    if (c.mobile) base = Math.round(base * 0.8);
    return {
      temperature: 0.4,
      max_tokens: Math.min(c.mobile ? 200 : 300, base),
      frequency_penalty: 0.25,
      presence_penalty: 0.2
    };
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
      if (line === "") {
        blank++;
        if (blank <= 1 && out.length) out.push("");
        continue;
      }
      blank = 0;
      out.push(line);
    }
    return out.join(NL).trim();
  }

  function fallback(c, mode) {
    if (mode === "translate") return "";
    if (c.target === "zh") {
      return c.tier === "beginner"
        ? "你好！你好吗？(Hello! How are you?)"
        : "你好！今天你想聊什么？";
    }
    if (c.target === "fr") {
      return c.tier === "beginner"
        ? "Bonjour ! Comment allez-vous ?"
        : "Bonjour ! De quoi aimeriez-vous parler aujourd'hui ?";
    }
    return c.tier === "beginner"
      ? "Hi! How are you?"
      : "Hi! What would you like to talk about today?";
  }

  function normTurns(incoming) {
    var turns = [];
    var i, m;
    for (i = 0; i < incoming.length; i++) {
      m = incoming[i];
      if (m && (m.role === "user" || m.role === "assistant") && m.content) {
        turns.push({ role: m.role, content: String(m.content).slice(0, MAX_TURN_CHARS) });
      }
    }
    turns = turns.slice(-MAX_HISTORY);
    if (!turns.length || turns[turns.length - 1].role !== "user") {
      turns.push({ role: "user", content: "Hello" });
    }
    var last = turns[turns.length - 1];
    last.content = String(last.content).slice(0, MAX_INPUT_CHARS);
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

  function contextNote(c) {
    return "[Learner context: studying " + c.targetName + " at " + c.levelLabel +
      " (" + c.cefr + "), " + c.words + " words known, " + c.sessions +
      " sessions, " + c.streak + "-day streak. Explain in " + c.uiName +
      ". Keep every reply short enough to read on a phone.]";
  }

  /* ---------- engine ---------- */

  function importWebLLM(i) {
    i = i || 0;
    return import(CDNS[i]).catch(function (e) {
      if (i + 1 < CDNS.length) return importWebLLM(i + 1);
      throw new Error("Could not download the WebLLM runtime. Check the network connection.");
    });
  }

  function load(onProgress) {
    if (engine) return Promise.resolve(engine);
    if (loading) return loading;

    if (!isSupported()) {
      lastError = unsupportedMessage();
      return Promise.reject(new Error(lastError));
    }

    loading = probe().then(function (ok) {
      if (!ok) {
        throw new Error("WebGPU is present but this device refused a GPU adapter, so the model cannot run here.");
      }
      return importWebLLM(0);
    }).then(function (webllm) {
      var id = preferredModel();
      var cfg = webllm.prebuiltAppConfig;
      var listed = cfg && Array.isArray(cfg.model_list) &&
        cfg.model_list.some(function (m) { return m && m.model_id === id; });
      if (!listed) id = MODEL_MOBILE;
      activeModel = id;
      return webllm.CreateMLCEngine(id, {
        initProgressCallback: function (p) {
          if (typeof onProgress === "function") {
            try { onProgress(p || {}); } catch (e) { /* ignore UI errors */ }
          }
        }
      });
    }).then(function (e) {
      engine = e;
      loading = null;
      lastError = null;
      return engine;
    }).catch(function (e) {
      loading = null;
      activeModel = null;
      var msg = String((e && e.message) || e || "");
      if (/memory|allocat|out of bounds|abort/i.test(msg)) {
        msg = "WebGPU ran out of memory on this device while loading the model. " + msg;
      }
      lastError = msg;
      throw new Error(msg);
    });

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

    return engine.chat.completions.create({
      messages: composeMessages(incoming, c, mode, contextNote(c)),
      temperature: opts.temperature != null ? opts.temperature : b.temperature,
      top_p: 0.9,
      max_tokens: opts.max_tokens != null ? Math.min(320, opts.max_tokens) : b.max_tokens,
      frequency_penalty: b.frequency_penalty,
      presence_penalty: b.presence_penalty,
      stop: [NL + "User:", NL + "Learner:", NL + "Student:", NL + "Tutor:", NL + "Assistant:"],
      n: 1,
      stream: false
    }).then(function (r) {
      var raw = (r && r.choices && r.choices[0] && r.choices[0].message &&
        r.choices[0].message.content) || "";
      return clean(raw) || fallback(c, mode);
    });
  }

  function unload() {
    if (!engine) return Promise.resolve();
    var cur = engine;
    engine = null;
    activeModel = null;
    try {
      return Promise.resolve(cur.unload ? cur.unload() : undefined).catch(function () {});
    } catch (e) {
      return Promise.resolve();
    }
  }

  window.DailyLingoLocalAI = {
    get modelId() { return activeModel || preferredModel(); },
    approximateDownload: function () {
      return preferredModel() === MODEL_MOBILE ? "about 400 MB" : "about 1.1 GB";
    },
    isSupported: isSupported,
    isReady: function () { return !!engine; },
    isLoading: function () { return !!loading; },
    isMobile: isMobile,
    probe: probe,
    diagnose: diagnose,
    lastError: function () { return lastError; },
    load: load,
    chat: chat,
    unload: unload,
    context: buildContext,
    setContext: function (p) { overrides = p || null; return buildContext(); },
    clearContext: function () { overrides = null; },
    refresh: function () { return buildContext(); },
    compose: function (msgs, o) {
      var list = msgs || [];
      return composeMessages(list, buildContext(), (o && o.mode) || detectMode(list), contextNote(buildContext()));
    }
  };
})();