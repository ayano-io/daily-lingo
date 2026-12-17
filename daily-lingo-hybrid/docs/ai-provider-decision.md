# AI provider decision — launch with no user charges

## Decision

Keep Daily Lingo free for learners at launch. Build an adapter-based AI layer so the product is not locked to one model vendor.

## Candidate services

### 1. Google Gemini API — first hosted prototype candidate
Google currently advertises a free API tier for selected models. This is useful for a controlled prototype and evaluation. Free-tier model availability, quotas, and rate limits can change. Google's pricing page also states that content on the free tier may be used to improve its products. Do not send sensitive personal data or private learner records without an appropriate privacy review and user-facing disclosure.

Official pricing: https://ai.google.dev/gemini-api/docs/pricing

### 2. Llama — open-weight model option
Llama models can be downloaded and self-hosted subject to their applicable license terms. Self-hosting is not automatically free: inference requires suitable hardware or a hosting provider. Small models may be suitable for constrained tasks, but language quality and response latency must be benchmarked for the languages Daily Lingo supports.

Official model access and licenses: https://ai.meta.com/resources/models-and-libraries/llama-downloads/

### 3. Cloudflare Workers AI — hosted open-model evaluation candidate
Cloudflare currently documents a free allocation of 10,000 Neurons per day on its Workers Free plan, with requests failing after the free allocation is exceeded unless the account is upgraded. This can be useful for a small pilot, but model-specific availability, quality, and limits need testing.

Official pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/

## Proposed rollout

1. Build the app and tutor UX against the local mock provider.
2. Benchmark a small set of Gemini and Llama-family options on representative prompts in English, Arabic, Chinese, and additional target languages.
3. Compare answer quality, latency, free quota, data-use terms, regional availability, and reliability.
4. Select one initial hosted provider for a limited pilot, with a second provider adapter as a fallback candidate.
5. Keep AI optional; traditional learning must always work without it.
6. Enforce backend-only credentials, per-user quotas, daily global budget ceilings, request-size limits, abuse protection, and clear outage messaging.
7. If free quotas are exhausted, gracefully pause AI features or switch to an available approved provider. Never silently incur charges.

## User promise

At launch, learners are not charged for core learning or AI features. AI availability may be subject to fair-use limits and service-provider free-tier quotas. Do not promise unlimited AI or guaranteed permanent free access to third-party inference.

## Privacy and safety

- Never put provider API keys in browser JavaScript, HTML, GitHub, or a native app bundle.
- Send only the minimum learner context required for a request.
- Avoid sending account identifiers, contact information, or sensitive profile data to model providers.
- Clearly disclose when provider free-tier data-use terms apply.
- Provide user controls for conversation history and deletion.
- Evaluate generated language corrections and examples before production release.
