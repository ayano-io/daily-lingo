/* Daily Lingo AI provider contract
 * Browser-safe interface only. Real provider credentials must never be placed here.
 * This module deliberately does not make network requests.
 */
(function (root) {
  "use strict";

  var REQUIRED_METHODS = [
    "sendTutorMessage",
    "correctWriting",
    "generatePractice"
  ];

  function validateProvider(provider) {
    if (!provider || typeof provider !== "object") {
      throw new TypeError("An AI provider object is required.");
    }
    REQUIRED_METHODS.forEach(function (method) {
      if (typeof provider[method] !== "function") {
        throw new TypeError("AI provider is missing method: " + method);
      }
    });
    return provider;
  }

  function createRequestContext(input) {
    input = input || {};
    return {
      interfaceLanguage: String(input.interfaceLanguage || "en"),
      targetLanguage: String(input.targetLanguage || "en"),
      nativeLanguage: String(input.nativeLanguage || "en"),
      proficiencyLevel: String(input.proficiencyLevel || "beginner"),
      learningGoals: Array.isArray(input.learningGoals) ? input.learningGoals.slice(0, 10) : [],
      weakVocabulary: Array.isArray(input.weakVocabulary) ? input.weakVocabulary.slice(0, 30) : [],
      recentMistakes: Array.isArray(input.recentMistakes) ? input.recentMistakes.slice(0, 20) : []
    };
  }

  root.DailyLingoAI = root.DailyLingoAI || {};
  root.DailyLingoAI.validateProvider = validateProvider;
  root.DailyLingoAI.createRequestContext = createRequestContext;
  root.DailyLingoAI.requiredMethods = REQUIRED_METHODS.slice();
})(typeof window !== "undefined" ? window : globalThis);
