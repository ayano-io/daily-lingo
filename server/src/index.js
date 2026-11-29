import "dotenv/config";
import { createServer } from "node:http";
import { GoogleGenAI } from "@google/genai";

const PORT = Number(process.env.PORT || 8787);
const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "http://localhost:5500";
const MAX_BODY_BYTES = 12_000;
const MAX_MESSAGE_CHARS = 4_000;
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 12;
const requests = new Map();

const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

function send(res, status, payload, origin) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": origin === ALLOWED_ORIGIN ? origin : "null",
    "vary": "Origin"
  });
  res.end(JSON.stringify(payload));
}

function isRateLimited(ip) {
  const now = Date.now();
  const entry = requests.get(ip);
  if (!entry || now - entry.start >= WINDOW_MS) {
    requests.set(ip, { start: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_REQUESTS_PER_WINDOW;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(JSON.parse(body || "{}")); }
      catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

const server = createServer(async (req, res) => {
  const origin = req.headers.origin || "";
  if (origin && origin !== ALLOWED_ORIGIN) {
    return send(res, 403, { error: "Origin not allowed" }, origin);
  }

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": ALLOWED_ORIGIN,
      "access-control-allow-methods": "POST, GET, OPTIONS",
      "access-control-allow-headers": "content-type",
      "vary": "Origin"
    });
    return res.end();
  }

  if (req.method === "GET" && req.url === "/health") {
    return send(res, 200, { ok: true, provider: "gemini", configured: Boolean(ai) }, origin);
  }

  if (req.method !== "POST" || req.url !== "/api/tutor") {
    return send(res, 404, { error: "Not found" }, origin);
  }

  if (!ai) {
    return send(res, 503, { error: "AI service is not configured on the server." }, origin);
  }

  const ip = req.socket.remoteAddress || "unknown";
  if (isRateLimited(ip)) {
    return send(res, 429, { error: "Please wait a moment before trying again." }, origin);
  }

  try {
    const body = await readJson(req);
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const targetLanguage = typeof body.targetLanguage === "string" ? body.targetLanguage.trim().slice(0, 60) : "the target language";
    const uiLanguage = typeof body.uiLanguage === "string" ? body.uiLanguage.trim().slice(0, 60) : "English";

    if (!message || message.length > MAX_MESSAGE_CHARS) {
      return send(res, 400, { error: `Message must be between 1 and ${MAX_MESSAGE_CHARS} characters.` }, origin);
    }

    const response = await ai.models.generateContent({
      model: MODEL,
      contents: message,
      config: {
        systemInstruction: [
          "You are Daily Lingo, a patient multilingual language-learning tutor.",
          `Help the learner practise ${targetLanguage}. Explain in ${uiLanguage} unless the learner asks otherwise.`,
          "Be encouraging, concise, and accurate. Correct mistakes gently, explain why, and give one short example.",
          "Do not claim to assess pronunciation from text. Do not request sensitive personal information."
        ].join(" ")
      }
    });

    const text = response.text?.trim();
    if (!text) return send(res, 502, { error: "The tutor returned an empty response. Please try again." }, origin);
    return send(res, 200, { reply: text, provider: "gemini", model: MODEL }, origin);
  } catch (error) {
    const message = error?.message || "";
    if (message.includes("Request body too large")) {
      return send(res, 413, { error: "Request is too large." }, origin);
    }
    console.error("Tutor request failed:", message.slice(0, 300));
    return send(res, 502, { error: "The AI tutor is temporarily unavailable. Please try again later." }, origin);
  }
});

server.listen(PORT, () => {
  console.log(`Daily Lingo AI server listening on port ${PORT}`);
});
