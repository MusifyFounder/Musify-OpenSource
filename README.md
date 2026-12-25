# Musify

Musify is a music player for Windows and Android. Organize recordings in playlists, follow synchronized lyrics, and adjust sound with a ten-band equalizer, reverb, tempo and spatial controls. The two clients share a React interface and can sync a library through a self-hosted Node.js service.

[Quick start](#quick-start) · [Development](docs/DEVELOPMENT.md) · [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

![Musify Home showing a recently played collection and the persistent playback controls](docs/screenshots/home.png)

*Browser preview with a fictional collection. The [Playwright fixture](tests/docs-preview.spec.js) generates the artwork and account locally.*

## Quick start

Use **Node.js 24**, npm and Git. From a clone of this repository, run

```sh
npm ci
npm run dev:ui
```

Open [localhost:5173](http://localhost:5173) and choose **Skip for now, continue as Guest**. This starts the interface with an empty library. You can explore navigation, settings and responsive layouts without credentials. Network search, accounts and synchronization need the [local services](docs/DEVELOPMENT.md#run-the-services).

To try the interface with sample data, stop the dev server and run

```sh
npx playwright install chromium
npm run test:ui -- tests/docs-preview.spec.js --headed
```

The test opens Home and Audio Remixer in Chromium, saves screenshots in `test-results/` and closes. It uses no external music, accounts or API keys.

## What works where

| Feature | Windows | Android |
| --- | --- | --- |
| Player | Electron, desktop mini player, media controls and optional Discord presence | Capacitor, compact island and Media3 background session for supported audio |
| Discovery | Desktop resolver and provider player | Audius, files, authorized downloads and optional YouTube metadata search |
| Effects | Web Audio processing on compatible direct sources | Compatible direct audio and local files. YouTube embeds use the provider's own audio |
| Library | Likes, history, playlists and public Spotify link import | Local SQLite library with optional account sync and matching for saved recordings |

A playlist import brings in metadata. Availability depends on the recording, provider, region and device. Android YouTube playback needs a visible player and does not support background audio, downloads or custom effects. Musify ships without a music catalog or hosted account service.

<details>
<summary>See the Audio Remixer</summary>

![Audio Remixer showing presets, tempo, pitch, echo and reverb controls](docs/screenshots/remixer.png)

</details>

The server also supports Google and email accounts, plan-based feature access, voice commands, messaging and WebRTC calls. The public build has no payment processor. See [configuration and privacy](docs/CONFIGURATION.md) before enabling integrations.

## Working on Musify

| Task | Command |
| --- | --- |
| Run local tests | `npm test` |
| Run the focused browser suite | `npm run test:smoke` |
| Check source and public files | `npm run lint` and `npm run check:public` |
| Build the browser renderer | `npm run build` |
| Run the Windows app with local services | `npm start` |
| Build and sync the Android client | `npm run build:android` |

See the [development guide](docs/DEVELOPMENT.md) for prerequisites and troubleshooting, the [change log](CHANGELOG.md) for project history and [contributing guide](CONTRIBUTING.md) for first tasks. Please follow our [code of conduct](CODE_OF_CONDUCT.md).

## License

Musify's original code is available under the [MIT License](LICENSE). Dependencies, provider content and branding have separate considerations. Review the [third-party notices](THIRD_PARTY_NOTICES.md) before distributing packages, especially Windows builds containing FFmpeg. Use only recordings and services you have permission to access.
