# Pensieve Guidelines

## Project Layout

- Pensieve is an Electron + Vite + React desktop app for local-only recording, transcription, and summarization.
- Keep main-process code in `src/main`, renderer UI in `src/renderer`, and shared types or helpers in the root `src/*.ts` files.
- `src/main/domain` contains business logic, `src/main/ipc` exposes typed IPC surfaces, and `src/renderer/api.ts` is the renderer entrypoint for main-process capabilities.
- `docs/` contains documentation sources and `specs/` contains feature or product specs.

## Build And Validation

- Use Yarn from the repository root.
- Common commands:
  - `yarn typecheck`
  - `yarn test`
  - `yarn test:coverage`
  - `yarn lint`
  - `yarn lint:fix`
- Run the narrowest relevant validation after changes, and prefer `yarn test` plus `yarn typecheck` for cross-cutting changes.

## Architecture

- Keep business logic in `src/main/domain/*` and keep IPC files in `src/main/ipc/*-api.ts` thin.
- Define each IPC surface as one exported object literal and mirror new channels in `src/renderer/api.ts` with `createRendererIpc<typeof backendApi>("channel")`.
- Add new cache or invalidation keys to `src/query-keys.ts` instead of introducing inline strings in renderer or main code.
- Keep renderer code behind the typed IPC wrappers rather than importing main-process modules directly.
- When extending recorder state shared across windows, follow the Zustand plus `recorderIpcApi.setState(...)` synchronization pattern in `src/renderer/recorder/state.ts`.

## Fork-Specific Subsystems

This fork carries features that upstream lukasbach/pensieve does not have. When changing them, keep the following in mind:

- **Recording streams (`src/main/domain/history.ts` + `src/renderer/recorder/state.ts`)**: recordings are streamed to disk in ~1s MediaRecorder chunks instead of being buffered in memory. The renderer appends chunks to a staging folder `.pending-<key>/` (hidden via the leading dot) through `historyApi.beginRecordingStream/appendRecordingChunk`; `saveRecording` moves those files into the final recording folder, and `discardRecordingStream` removes them on abort. `history.init()` recovers crashed sessions via `recoverPendingRecordings` — never list or delete `.pending-*` folders in UI code; history listing already filters dot-folders.
- **Calendar scheduling (`src/main/domain/calendar-scheduler.ts` + `src/main/domain/outlook.ts`)**: a main-process poller checks Microsoft Graph calendar events and prompts (or auto-starts) recordings via `recorderIpc.sendEvent("start", init)`; the main-window host binds `start` in `src/renderer/recorder/use-host-recorder-ipc.ts`. Meeting name, attendees, and `calendarEvent` are stored in `RecordingMeta`. Microsoft auth uses MSAL device-code flow with a token cache at `userData/msal-token-cache.json`; the scheduler lifecycle is driven by `calendarScheduler.syncFromSettings()` on settings save/reset.
- **AWS Bedrock (`src/main/domain/chat-model.ts` + `src/main/domain/embeddings.ts`)**: an additional LLM/embedding provider next to ollama/openai. Credentials are never stored — they resolve through the AWS SDK default credential chain with an optional profile name (`providers.bedrock.profile`). Embedding configuration signatures include the Bedrock region/profile so stored embeddings invalidate correctly.
- **Remote Whisper (`src/main/domain/whisper.ts`)**: when `useRemoteWhisper` is set, `processWavFile` posts the WAV to the configured server, maps the segments with `mapRemoteWhisperResponse`, writes `transcript.json` itself, and falls back to local whisper.cpp on any failure. Connection testing goes through `mainApi.testRemoteWhisperConnection`.
- **Recorder start events**: `RecordingIpcEvents` includes `start` which carries an optional `RecordingStartInit` (`meta`, `autoEndTime`, `askBeforeAutoEnd`); it is how calendar-triggered recordings begin. Any main-process code that needs to start a recording must go through `recorderIpc.sendEvent("start", ...)` rather than reaching into renderer state.

## Conventions

- Follow `.github/instructions/electron-architecture.instructions.md` for deeper main and renderer boundary guidance.
- Follow `.github/instructions/vitest-mocking.instructions.md` for colocated spec files, `vi.hoisted(...)`, and module-reset patterns.
- Keep tests next to the implementation as `*.spec.ts` or `*.spec.tsx`.
- Match existing patterns in neighboring files before introducing new abstractions, directories, or naming schemes.
- Keep shared modules (`src/types.ts`, `src/tagging.ts`, `src/utils.ts`) free of Electron imports so renderer code and tests can import them without an Electron runtime; resolve main-only defaults (e.g. `core.recordingsFolder`) during settings normalization in `src/main/domain/settings.ts`.
- Write path assertions in specs with `path.join(...)` instead of hardcoded separators so tests pass on Windows and Linux.
