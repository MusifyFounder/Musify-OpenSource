# Development guide

[Home](../README.md) · [Configuration](CONFIGURATION.md) · [Architecture](ARCHITECTURE.md)

Use Node.js 24, npm and a clean checkout. Run `npm ci` from the root. Installation runs dependency setup scripts, including FFmpeg and native input support. Electron may fetch its runtime on first use. No developer needs an existing Musify account, deployment key or production database to run the local checks.

## Run the services

1. Start a disposable MongoDB instance. Use a replica set for operations that use transactions, including account removal.
2. Copy [the environment template](../.env.example) to `.env`. On PowerShell run `Copy-Item .env.example .env`. On macOS or Linux use `cp .env.example .env`.
3. Set `MONGODB_URI=mongodb://127.0.0.1:27017/musify_dev` or use your own development URI with a dedicated database name. Use the same database in the URI and any override. The social service reads the URI directly.
4. Run `npm run dev`. The development launcher creates missing local token keys in the ignored `server/data/` directory. Keep this directory private. Windows users can run `npm start` instead to start the same services and Electron.
5. Check [API health](http://127.0.0.1:8787/health) and open [the interface](http://localhost:5173). Try email registration with a test identity. No OAuth setup is needed for email.

The dev server uses port 5173 for Vite, 8787 for the API and 3457 for Socket.IO. Stop it before running another launcher. `npm run server` starts the standalone service and requires explicit token secrets. See [configuration](CONFIGURATION.md).

## Test a change

```sh
npm run check:public
npm run lint
npm test
npx playwright install chromium
npm run test:smoke
npm run build
```

- `npm test` runs Node tests in `scripts/`. They include playback cancellation, account isolation, matching and voice fixtures. Tests that require MongoDB skip unless `MUSIFY_TEST_MONGODB_URI` is set. Use an isolated test replica set with permission to create and drop **test databases only**. Never supply a production URI.
- `npm run test:ui` runs all browser specs. A focused run looks like `npm run test:ui -- tests/account-isolation.spec.js --workers=1`. Playwright starts Vite. Stop existing Vite instances and use the default local service URLs for the fixtures.
- For native changes, test on the affected platform. Record OS, WebView or Electron version, audio source, account scope, steps and result. Distinguish emulator results from device results.
- Some scripts under `scripts/` are manual integration or release tools. Inspect their inputs first. They may open desktop windows, use the microphone, download tools or contact live services. They are outside the default test suite.

## Android

Use JDK 21, Android SDK platform 36 and build tools 36. Set `JAVA_HOME` and `ANDROID_HOME`. The minimum Android API is 24.

```sh
npm run build:android
cd android
./gradlew :app:assembleDebug
```

On Windows use `.\gradlew.bat :app:assembleDebug`. Find the APK under `android/app/build/outputs/apk/debug/`. Use a test device or emulator. A debug certificate cannot update an install signed by another key. Preserve local data before changing installs.

`npm run build:android:web` only builds web assets into `build/android-web/`. Android mode includes `android-player.js`. A plain browser build omits that bridge. Run `npm run build:android` again after changing the renderer or plugins.

## Windows

Use `npm start` during development. For an unpacked local check run `npm run build:ico`, `npm run build` and `npx electron-builder --win --dir --publish never`. Run `npm run audit:win -- --dir` to inspect the unpacked archive. The package reads public endpoints from the build configuration. The API and database run separately. Read the [release checklist](RELEASING.md) before sharing any binaries.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Blank library or network errors in UI-only mode | Start local services or use the browser fixture. |
| API exits at startup | Check MongoDB availability, database name and token key lengths. |
| Title search and link playback differ on Android | Confirm the optional catalog endpoint and key. The player can accept a supported link without a title search. |
| Effects are unavailable | Check the source type in Now Playing. A provider embed owns its own output. |
| Browser checks fail after a URL change | Restore the default local ports and restart Vite. Run a single spec with one worker. |
