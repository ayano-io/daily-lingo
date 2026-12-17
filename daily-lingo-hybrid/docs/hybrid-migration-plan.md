# Daily Lingo hybrid transformation plan

## Product decision

Daily Lingo is a hybrid multilingual learning platform with one combined dashboard and dedicated learning modes:

- Traditional Learning: vocabulary, flashcards, spaced repetition, quizzes, typing, stories, and progress.
- AI Learning: tutor conversations, voice practice, writing correction, explanations, and generated exercises.
- Shared learner profile: both modes read and update the same goals, language levels, vocabulary mastery, and mistake history.

AI is an enhancement, not a requirement for the traditional learning experience. Traditional lessons must remain usable when AI services are unavailable.

## Current repository audit (initial)

Repository: `ayano-io/daily-lingo`
Baseline branch: `main`
Working branch: `hybrid-redesign`

Current repository contains `index.html`, `ui.js`, `en.js`, and `zh.js`.

Observed in the existing app:
- Single-page HTML/CSS/JavaScript application; most application logic and substantial content are embedded in `index.html`.
- Traditional learning includes flashcards, spaced repetition, vocabulary, quizzes, typing practice, stories, streaks, goals, and statistics.
- Learning-language catalogs currently cover Chinese (HSK levels) and English (A1–B1).
- Interface translations include English, Arabic, and Chinese.
- Progress is stored in browser `localStorage` under `dailylingo.v2`, with legacy migration from `dailyhanzi.v1`.
- Existing speech uses browser `speechSynthesis` for text-to-speech. It is not microphone speech recognition or a live AI voice tutor.
- The current profile and export/import controls are important data-preservation paths.

The initial inspection does not yet constitute a complete runtime, accessibility, security, or content-license audit. Those require running the app and testing it in browsers/devices.

## Target product structure

### Combined dashboard
- Daily goal and progress
- Continue learning
- Traditional Learning entry point
- AI Tutor entry point
- Recommendations based on actual learner history
- Recent activity and saved learning state

### Dedicated navigation
- Home
- Learn
- AI Tutor
- Stories
- Progress
- Profile

Quiz and typing practice remain accessible within Traditional Learning / Practice rather than being removed.

## Target technical architecture

Recommended staged architecture:
- TypeScript application with shared UI and learning-domain packages.
- Expo / React Native with web support for shared web and native mobile development.
- Supabase for authentication, PostgreSQL data, and secure server-side functions.
- Provider-neutral AI service interface. Provider credentials are held only in server-side secrets.
- Speech adapters separated into speech-to-text, text-to-speech, and optional real-time voice capabilities.
- Language registry and content packs so new languages can be added through data/configuration and language-specific rules rather than rewriting the app.

Suggested modules:
- `learning-engine`: flashcards, review scheduling, quizzes, stories, typing.
- `ai-engine`: tutor orchestration, correction, lesson generation, recommendations.
- `voice-engine`: speech capture, transcription, speech output, voice session state.
- `language-system`: language metadata, UI translations, RTL, scripts, phonetics, proficiency frameworks.
- `progress-engine`: shared progress events, mastery, goals, streaks and analytics.
- `data-access`: repositories and synchronization.
- `shared-types`: domain contracts.

## Data model (initial)

- profiles
- learner_languages
- vocabulary_items
- vocabulary_progress
- lessons
- lesson_attempts
- conversations
- conversation_messages
- learner_mistakes
- learning_sessions
- daily_goals
- progress_events

Use user-scoped authorization policies for all personal records. Include data export and account deletion. Keep a local-first or cached learning path so traditional learning is not blocked by connectivity.

## AI without an API key

Development can begin immediately without an API key:
1. Define provider-neutral interfaces and typed request/response contracts.
2. Implement a deterministic mock tutor for UI development and scripted demonstrations.
3. Clearly label mock/demo responses; do not present them as live AI.
4. Build lesson, correction, and conversation UI against the same interface.
5. Add a server-side provider adapter later when a provider key and billing/account access are available.
6. Store the key in server-side environment secrets only; never commit it or expose it to the browser/mobile bundle.

A mock adapter is for development and UI testing, not a substitute for a production AI model.

## Voice plan without paid AI credentials

- Preserve existing browser/device text-to-speech for supported languages.
- Design microphone and voice-session UI with explicit permission/error states.
- Where supported, evaluate native or browser speech recognition for a no-key prototype; support varies by platform and language and must be tested.
- Production-quality transcription, pronunciation scoring, and conversational AI may require a speech/AI provider and incur usage costs.
- Do not claim pronunciation scoring from transcription alone.

## Migration principles

1. Never modify or delete the live `main` branch during initial migration.
2. Keep `hybrid-redesign` as the isolated development branch.
3. Record existing storage keys and export/import formats before changing state.
4. Write a migration adapter from `dailylingo.v2` to the new learner model; preserve the original export as a rollback path.
5. Migrate traditional learning first and verify parity before replacing the old interface.
6. Add AI as a separate mode that consumes shared learner context.
7. Test web, Android, iOS, RTL, offline/cached learning, and data recovery.
8. Deploy only after feature parity and regression checks pass.

## Delivery order

### Milestone 0 — Baseline and preservation
- Confirm all current files and deployment configuration.
- Capture baseline screenshots and test cases.
- Document localStorage schema and export/import.
- Confirm content sources and licenses.

### Milestone 1 — Hybrid shell
- New combined dashboard.
- Dedicated Learn and AI Tutor sections.
- Shared navigation, theme, UI language, and learning-language selection.

### Milestone 2 — Traditional learning parity
- Migrate flashcards and review scheduling.
- Migrate quizzes, typing, stories, custom words, profile, stats, and backup/restore.
- Verify existing user progress can be imported.

### Milestone 3 — AI foundations
- AI provider interface and mock adapter.
- Tutor text conversation.
- Context assembly from learner profile and mistakes.
- Writing correction and generated practice.

### Milestone 4 — Voice
- Speech capture and transcription adapter.
- Existing TTS retained as fallback.
- Spoken tutor responses and interruption/error handling.
- Platform and language compatibility tests.

### Milestone 5 — Accounts and synchronization
- Authentication.
- Secure user-scoped database.
- Local-to-cloud migration and conflict handling.
- Export/delete controls.

### Milestone 6 — Release readiness
- Cross-platform testing.
- Performance and accessibility.
- AI cost limits, rate limits, and privacy review.
- Competition demo with clearly identified live vs demo functionality.

## Acceptance criteria

- Traditional learning works without AI credentials and during AI outages.
- Existing user progress can be exported and migrated without silent loss.
- AI and traditional modes update the same learner profile.
- New language packs can be registered without rewriting core learning logic.
- No API key appears in source control or client bundles.
- Voice availability and limitations are communicated honestly per platform/language.
- Web, Android, and iOS builds pass the agreed smoke tests.
