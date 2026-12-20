/* ============================================================================
   Daily Lingo — cloud-ai.js   (bring-your-own-key, OpenAI-compatible)

   The learner pastes their OWN key. It is stored in this browser only, under a
   storage key that is deliberately separate from progress, so QR sync and
   JSON export can never carry it. Nothing here is a shared or bundled key.

   Works on phones because it is a plain HTTPS fetch — no WebGPU, no download.
   ========================================================================== */
(function () {
  "use strict";

  var NL = String.fromCharCode(10);
  var CFG_KEY = "dailylingo.cloud.v1";
  var TIMEOUT_MS = 45000;

  var PROVIDERS = [
    {
      id: "openrouter", name: "OpenRouter",
      base: "https://openrouter.ai/api/v1",
      model: "z-ai/glm-4.5-air:free",
      models: ["z-ai/glm-4.5-air:free", "qwen/qwen3-coder:free", "deepseek/deepseek-chat-v3-0324:free", "meta-llama/llama-3.3-70b-instruct:free"],
      signup: "https://openrouter.ai/keys",
      browser: true,
      note: "Free models, 20 requests/min and 50/day. Calls work straight from the browser."
    },
    {
      id: "zai", name: "Z.ai · GLM",
      base: "https://api.z.ai/api/paas/v4",
      model: "glm-4.5-flash",
      models: ["glm-4.5-flash", "glm-4.7-flash", "glm-4.5-air", "glm-4.6"],
      signup: "https://z.ai/manage-apikey/apikey-list",
      browser: false,
      note: "Flash models are listed at $0. Server-oriented endpoint — if the browser blocks it, use OpenRouter."
    },
    {
      id: "siliconflow", name: "SiliconFlow",
      base: "https://api.siliconflow.cn/v1",
      model: "Qwen/Qwen3-8B",
      models: ["Qwen/Qwen3-8B", "Qwen/Qwen2.5-7B-Instruct", "deepseek-ai/DeepSeek-V3"],
      signup: "https://cloud.siliconflow.cn/account/ak",
      browser: false,
      note: "Qwen3-8B is permanently free. Free tier needs real-name verification."
    },
    {
      id: "dashscope", name: "Alibaba · Qwen",
      base: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
      model: "qwen-plus",
      models: ["qwen-plus", "qwen-turbo", "qwen-flash", "qwen-max"],
      signup: "https://bailian.console.alibabacloud.com/",
      browser: false,
      note: "New accounts get a token allowance, Singapore region only. Trial, not permanent."
    },
    {
      id: "deepseek", name: "DeepSeek",
      base: "https://api.deepseek.com/v1",
      model: "deepseek-chat",
      models: ["deepseek-chat", "deepseek-reasoner"],
      signup: "https://platform.deepseek.com/api_keys",
      browser: false,
      note: "Very cheap rather than free. Reasoner returns thinking blocks, which we strip."
    },
    {
      id: "moonshot", name: "Moonshot · Kimi",
      base: "https://api.moonshot.cn/v1",
      model: "moonshot-v1-8k",
      models: ["moonshot-v1-8k", "moonshot-v1-32k", "kimi-latest"],
      signup: "https://platform.moonshot.cn/console/api-keys",
      browser: false,
      note: "Chinese-first endpoint. Long context, good Chinese."
    },
    {
      id: "custom", name: "Custom endpoint",
      base: "", model: "", models: [], signup: "",
      browser: false,
      note: "Any OpenAI-compatible /chat/completions URL, including your own proxy."
    }
  ];

  var cfg = null;
  var inflight = null;

  function defaults() {
    return {
      provider: "openrouter", base: "", model: "", key: "",
      temperature: 0.5, maxTokens: 400, stream: true,
      enabled: false, verified: false
    };
  }

  function read() {
    if (cfg) return cfg;
    var d = defaults();
    try {
      var raw = window.localStorage.getItem(CFG_KEY);
      if (raw) {
        var p = JSON.parse(raw);
        if (p && typeof p === "object") {
          Object.keys(d).forEach(function (k) { if (p[k] != null) d[k] = p[k]; });
        }
      }
    } catch (e) { /* fresh config */ }
    d.temperature = clamp(Number(d.temperature), 0, 1.5, 0.5);
    d.maxTokens = Math.round(clamp(Number(d.maxTokens), 64, 2048, 400));
    d.stream = d.stream !== false;
    d.enabled = d.enabled === true;
    d.verified = d.verified === true;
    cfg = d;
    return cfg;
  }

  function persist() {
    try { window.localStorage.setItem(CFG_KEY, JSON.stringify(read())); } catch (e) { /* private mode */ }
  }

  function clamp(v, lo, hi, fb) {
    if (!isFinite(v)) return fb;
    return Math.min(hi, Math.max(lo, v));
  }

  function provider(id) {
    var c = read();
    var want = id || c.provider;
    for (var i = 0; i < PROVIDERS.length; i++) if (PROVIDERS[i].id === want) return PROVIDERS[i];
    return PROVIDERS[0];
  }

  function baseUrl() {
    var c = read(), p = provider();
    var b = String(c.base || "").trim() || p.base;
    return b.replace(/\/+$/, "");
  }

  function modelId() {
    var c = read(), p = provider();
    return String(c.model || "").trim() || p.model;
  }

  function isConfigured() {
    var c = read();
    return !!(String(c.key || "").trim() && baseUrl() && modelId());
  }

  function maskedKey() {
    var k = String(read().key || "");
    if (!k) return "";
    if (k.length <= 10) return k.slice(0, 2) + "••••";
    return k.slice(0, 4) + "••••••••" + k.slice(-4);
  }

  function setConfig(patch) {
    var c = read();
    if (!patch || typeof patch !== "object") return publicConfig();
    Object.keys(patch).forEach(function (k) {
      if (!(k in c)) return;
      c[k] = patch[k];
    });
    c.temperature = clamp(Number(c.temperature), 0, 1.5, 0.5);
    c.maxTokens = Math.round(clamp(Number(c.maxTokens), 64, 2048, 400));
    if (Object.prototype.hasOwnProperty.call(patch, "key") ||
        Object.prototype.hasOwnProperty.call(patch, "provider") ||
        Object.prototype.hasOwnProperty.call(patch, "base") ||
        Object.prototype.hasOwnProperty.call(patch, "model")) {
      c.verified = false;
    }
    if (patch.provider && !patch.base) c.base = "";
    if (patch.provider && !patch.model) c.model = "";
    persist();
    return publicConfig();
  }

  function publicConfig() {
    var c = read(), p = provider();
    return {
      provider: c.provider, providerName: p.name,
      base: baseUrl(), model: modelId(),
      hasKey: !!String(c.key || "").trim(), maskedKey: maskedKey(),
      temperature: c.temperature, maxTokens: c.maxTokens, stream: c.stream,
      enabled: c.enabled, verified: c.verified,
      browserFriendly: !!p.browser, note: p.note, signup: p.signup,
      models: p.models.slice(), configured: isConfigured()
    };
  }

  function forgetKey() {
    var c = read();
    c.key = ""; c.enabled = false; c.verified = false;
    persist();
    return publicConfig();
  }

  function headers() {
    var c = read(), p = provider();
    var h = { "Content-Type": "application/json", "Authorization": "Bearer " + String(c.key || "").trim() };
    if (p.id === "openrouter") {
      h["HTTP-Referer"] = location.origin || "https://localhost";
      h["X-Title"] = "Daily Lingo";
    }
    return h;
  }

  function stripReasoning(text) {
    var s = String(text == null ? "" : text);
    s = s.replace(/<\s*think\s*>[\s\S]*?<\s*\/\s*think\s*>/gi, "");
    s = s.replace(/<\s*think\s*>[\s\S]*$/gi, "");
    s = s.replace(/<\s*\/?\s*think\s*>/gi, "");
    s = s.replace(/^\s*(Tutor|Assistant|Daily Lingo)\s*:\s*/i, "");
    var parts = s.split(NL), out = [], blank = false, i, line;
    for (i = 0; i < parts.length; i++) {
      line = parts[i].trim();
      if (line === "") { if (!blank && out.length) { out.push(""); blank = true; } continue; }
      blank = false; out.push(line);
    }
    return out.join(NL).trim();
  }

  function fail(code, message, retryAfter) {
    var e = new Error(message);
    e.code = code;
    if (retryAfter) e.retryAfter = retryAfter;
    return e;
  }

  function mapStatus(status, body, retryAfter) {
    var detail = "";
    try {
      var j = JSON.parse(body);
      detail = (j.error && (j.error.message || j.error.code)) || j.message || "";
    } catch (e) { detail = String(body || "").slice(0, 180); }
    if (status === 401 || status === 403) return fail("KEY", detail || "The key was rejected.");
    if (status === 402) return fail("CREDITS", detail || "This account has no credit left.");
    if (status === 404) return fail("MODEL", detail || "Model or endpoint not found.");
    if (status === 429) return fail("RATE", detail || "Rate limit reached.", retryAfter);
    if (status >= 500) return fail("DOWN", detail || "The provider had a server error.");
    return fail("HTTP", detail || ("Request failed with status " + status));
  }

  function normalize(messages) {
    var out = [], i, m;
    for (i = 0; i < messages.length; i++) {
      m = messages[i];
      if (!m || !m.role || m.content == null) continue;
      out.push({ role: m.role, content: String(m.content) });
    }
    return out;
  }

  function abort() {
    if (inflight) { try { inflight.abort(); } catch (e) {} inflight = null; }
  }

  async function send(messages, opts, onDelta) {
    opts = opts || {};
    if (!isConfigured()) throw fail("NOKEY", "Add a provider key first.");
    var c = read();
    var body = {
      model: opts.model || modelId(),
      messages: normalize(messages),
      temperature: opts.temperature != null ? Number(opts.temperature) : c.temperature,
      max_tokens: Math.round(opts.maxTokens != null ? Number(opts.maxTokens) : c.maxTokens),
      stream: !!(c.stream && onDelta)
    };
    if (opts.stop) body.stop = opts.stop;

    abort();
    var ctl = new AbortController();
    inflight = ctl;
    var timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, opts.timeout || TIMEOUT_MS);

    var res;
    try {
      res = await fetch(baseUrl() + "/chat/completions", {
        method: "POST", headers: headers(), body: JSON.stringify(body),
        signal: ctl.signal, mode: "cors", credentials: "omit"
      });
    } catch (e) {
      clearTimeout(timer); inflight = null;
      if (e && e.name === "AbortError") throw fail("ABORT", "Request cancelled.");
      throw fail("NETWORK", "Could not reach the provider. Either the network is down or this endpoint blocks browser requests (CORS).");
    }

    if (!res.ok) {
      clearTimeout(timer); inflight = null;
      var txt = "";
      try { txt = await res.text(); } catch (e) {}
      throw mapStatus(res.status, txt, res.headers.get("retry-after"));
    }

    if (body.stream && res.body && res.body.getReader) {
      var reader = res.body.getReader();
      var dec = new TextDecoder();
      var buf = "", acc = "", guard = 0;
      try {
        while (true) {
          var chunk = await reader.read();
          if (chunk.done) break;
          buf += dec.decode(chunk.value, { stream: true });
          var lines = buf.split(NL);
          buf = lines.pop() || "";
          for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line || line.indexOf("data:") !== 0) continue;
            var payload = line.slice(5).trim();
            if (payload === "[DONE]") { guard = 1; break; }
            try {
              var j = JSON.parse(payload);
              var d = j.choices && j.choices[0] && j.choices[0].delta;
              var piece = d && (d.content || (d.message && d.message.content));
              if (piece) { acc += piece; if (onDelta) onDelta(stripReasoning(acc), acc); }
            } catch (e) { /* partial frame */ }
          }
          if (guard) break;
        }
      } catch (e) {
        clearTimeout(timer); inflight = null;
        if (acc) return stripReasoning(acc);
        throw fail("NETWORK", "The stream dropped mid-reply.");
      }
      clearTimeout(timer); inflight = null;
      if (acc) return stripReasoning(acc);
      throw fail("EMPTY", "The provider returned an empty stream.");
    }

    var raw = "";
    try {
      var data = await res.json();
      raw = (data.choices && data.choices[0] && data.choices[0].message &&
        (data.choices[0].message.content || data.choices[0].message.reasoning_content)) || "";
    } catch (e) {
      clearTimeout(timer); inflight = null;
      throw fail("EMPTY", "Could not read the reply.");
    }
    clearTimeout(timer); inflight = null;
    var clean = stripReasoning(raw);
    if (!clean) throw fail("EMPTY", "The provider returned an empty reply.");
    return clean;
  }

  function chat(messages, opts, onDelta) {
    return send(Array.isArray(messages) ? messages : [], opts || {}, onDelta);
  }

  async function test() {
    var reply = await send(
      [{ role: "user", content: "Reply with the single word: ready" }],
      { maxTokens: 12, temperature: 0, timeout: 25000 }
    );
    setConfig({ verified: true });
    return reply;
  }

  async function listModels() {
    if (!String(read().key || "").trim()) throw fail("NOKEY", "Add a key first.");
    var ctl = new AbortController();
    var timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 15000);
    try {
      var res = await fetch(baseUrl() + "/models", { headers: headers(), signal: ctl.signal, mode: "cors", credentials: "omit" });
      clearTimeout(timer);
      if (!res.ok) throw mapStatus(res.status, await res.text());
      var j = await res.json();
      var arr = j.data || j.models || [];
      var ids = [];
      for (var i = 0; i < arr.length; i++) {
        var id = typeof arr[i] === "string" ? arr[i] : (arr[i] && arr[i].id);
        if (id) ids.push(String(id));
      }
      return ids.sort();
    } catch (e) {
      clearTimeout(timer);
      if (e && e.code) throw e;
      throw fail("NETWORK", "Could not list models. Type the model name manually.");
    }
  }

  window.DailyLingoCloudAI = {
    providers: PROVIDERS,
    config: publicConfig,
    setConfig: setConfig,
    forgetKey: forgetKey,
    isConfigured: isConfigured,
    isEnabled: function () { return read().enabled === true && isConfigured(); },
    enable: function (on) { return setConfig({ enabled: on !== false }); },
    chat: chat,
    test: test,
    listModels: listModels,
    abort: abort,
    strip: stripReasoning
  };
})();