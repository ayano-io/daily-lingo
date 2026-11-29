# Daily Lingo AI server (prototype)

This service keeps the Gemini API key on the server. Never put the key in browser code, mobile bundles, GitHub, screenshots, or chat messages.

## Requirements

- Node.js 22 or later
- A Gemini Developer API key from Google AI Studio

## Run locally

1. Copy `.env.example` to `.env`.
2. Put the replacement key in `.env` as `GEMINI_API_KEY=...`.
3. Keep `.env` untracked (the repository .gitignore excludes it).
4. From this directory run:

```sh
npm install
npm run dev
```

The health endpoint is `GET http://localhost:8787/health`. Tutor requests use `POST http://localhost:8787/api/tutor` with JSON:

```json
{
  "message": "How do I say 'I am learning'?",
  "targetLanguage": "English",
  "uiLanguage": "English"
}
```

Set `ALLOWED_ORIGIN` to the exact origin serving the frontend. The default is for a local dev server at `http://localhost:5500`.

## Deployment notes

Set `GEMINI_API_KEY`, `GEMINI_MODEL`, `PORT`, and `ALLOWED_ORIGIN` in the hosting provider's server-side environment settings. Do not commit a real `.env` file. The in-memory rate limiter is only a prototype safeguard; production needs shared rate limiting, authentication/abuse controls, monitoring, and an explicit spend/quota policy.

The endpoint currently accepts text only. Voice capture, speech recognition, and speech output are separate integrations and are not implemented here.
