# Groq AI server setup

1. Copy `.env.example` to `.env` and set `GROQ_API_KEY` in that local file. Never put the key in browser code or commit `.env`.
2. Start the server with `npm start` from this directory.
3. The app calls `/api/tutor` and `/api/translate` through this server. By default it allows local development origins and the configured LAN origin. Set `ALLOWED_ORIGINS` to a comma-separated list matching the exact origins you use.
4. Set `GROQ_MODEL` to an available Groq chat completion model if the default is unavailable.

The key is only read by the server. Do not expose port 8787 to the public internet without authentication, rate limiting, and spend controls. Groq requests leave the device and use the configured hosted model.
