# Working on Musify

Start with [the architecture map](docs/ARCHITECTURE.md) and [development guide](docs/DEVELOPMENT.md). Use Node.js 24. Install dependencies from the lockfile with `npm ci`.

## Scope changes

- Follow the active path from `src/main.jsx` through `src/platform/platformBridge.js`. The shared playback context has a historical Spotify name. Check the actual provider and platform before diagnosing a playback failure.
- Prefer a minimal fixture that reproduces the reported behavior. Use synthetic test data, allow users to cancel work and retain account boundaries when an operation completes late.
- Make source edits in `src/`, `shared/`, `electron/`, `server/` or the Android native source tree. Vite outputs, generated Capacitor assets, installers, test captures and development keys are local artifacts.
- Keep credentials out of client code, logs, screenshots and generated examples. Inspect the environment template to discover configuration names. Use disposable databases for tests.
- Keep release signing, public deployment, publication and external messages separate from local development.

## Verify and report

- Run `npm test` and `npm run lint`. Choose relevant Playwright specs from `tests/`. Use `--workers=1` when measuring audio timing under load.
- Build the renderer after UI changes. For Android changes run `npm run build:android` followed by the Gradle debug build. For desktop packaging changes check the unpacked archive with `npm run audit:win -- --dir`.
- Review the staged diff and run `npm run check:public`. Report exact failures, skipped checks, and whether results came from fixtures, an emulator or actual hardware. Never describe a local build as a published release.
