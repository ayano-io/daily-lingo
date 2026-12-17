/* Optional, in-browser AI for Daily Lingo. The model is loaded only after the learner opts in. */
(function () {
  "use strict";

  var MODEL_ID = "Qwen3-0.6B-q4f16_1-MLC";
  var WEBLLM_CDN = "https://esm.run/@mlc-ai/web-llm@0.2.89";
  var engine = null;
  var loading = null;

  function isSupported() {
    return !!(navigator.gpu && window.isSecureContext);
  }

  function load(onProgress) {
    if (engine) return Promise.resolve(engine);
    if (loading) return loading;
    if (!isSupported()) {
      return Promise.reject(new Error("WebGPU is unavailable. Open the app in a current Chrome or Edge browser on HTTPS or localhost, and update your graphics driver if needed."));
    }

    loading = import(WEBLLM_CDN).then(function (webllm) {
      return webllm.CreateMLCEngine(MODEL_ID, {
        initProgressCallback: function (progress) {
          if (typeof onProgress === "function") onProgress(progress || {});
        }
      });
    }).then(function (loadedEngine) {
      engine = loadedEngine;
      loading = null;
      return engine;
    }).catch(function (error) {
      loading = null;
      throw error;
    });
    return loading;
  }

  function chat(messages) {
    if (!engine) return Promise.reject(new Error("Load the local model first."));
    return engine.chat.completions.create({
      messages: messages,
      temperature: 0.7,
      max_tokens: 420,
      enable_thinking: false,
      stream: false
    }).then(function (result) {
      return result.choices[0].message.content || "";
    });
  }

  function unload() {
    if (!engine) return Promise.resolve();
    var current = engine;
    engine = null;
    return current.unload();
  }

  window.DailyLingoLocalAI = {
    modelId: MODEL_ID,
    approximateDownload: "1.4 GB",
    isSupported: isSupported,
    isReady: function () { return !!engine; },
    isLoading: function () { return !!loading; },
    load: load,
    chat: chat,
    unload: unload
  };
})();
