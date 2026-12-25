# How Musify works

[Home](../README.md) · [Development](DEVELOPMENT.md)

```mermaid
flowchart TD
  Views[React views and stores] --> Player[Playback and library context]
  Player --> Bridge[Platform bridge]
  Bridge --> Win[Electron preload and main process]
  Bridge --> Phone[Capacitor and Java plugins]
  Bridge --> API[Express account and library API]
  Win --> Resolver[Desktop resolver]
  Phone --> Local[SQLite and Media3]
  API --> DB[(MongoDB)]
  Views --> Social[Socket.IO signaling and WebRTC calls]
  Social --> DB
```

## Follow one track

1. [Startup](../src/main.jsx) awaits [platform initialization](../src/platform/platformBridge.js) before mounting React. The platform restores an account scope, loads local state and coordinates sync. The desktop notch has its own renderer.
2. [Search](../src/hooks/useDebouncedSearch.js) cancels old requests. Desktop requests cross the preload boundary. Android combines provider and local results. [Recording identity](../src/platform/recordingIdentity.mjs) and [capabilities](../src/platform/androidTrackCapabilities.mjs) distinguish a saved record from a playable source.
3. [SpotifyContext](../src/context/SpotifyContext.jsx) is the historical name of the shared player and library controller. It owns queue transitions, playback requests, the audio graph and saved playback state. A new request invalidates old asynchronous work.
4. [Hybrid playback](../src/services/hybridPlayer.mjs) transfers output between direct audio and the embedded player. Effects requiring the Web Audio graph need a compatible direct source. A video follower must remain silent when audio is already active.
5. [Android native code](../android/app/src/main/java/com/reyansh/musify) handles local storage, media sessions, file access and overlays. The foreground and background players must coordinate before starting audio.

## Find the right module

| Area | Start here |
| --- | --- |
| Navigation, theme and responsive layout | [MusifyApp](../src/MusifyApp.jsx), [design system](../src/design-system.css) |
| Permissions and feature access | [Auth store](../src/store/useAuthStore.js), [server profile](../server/security.mjs) |
| Native Windows operations | [Preload API](../electron/preload.cjs), [main process](../electron/main.cjs) |
| Account routes and library ownership | [Express](../server/index.mjs), [library](../server/library.mjs) |
| Voice commands and microphone | [Capture](../src/services/voiceCapture.mjs), [command parser](../src/services/voiceCommands.mjs) |
| Messaging and calls | [Social routes](../server/integrations.mjs), [signaling](../electron/voiceSignaling.cjs), [voice mesh](../src/services/voiceMesh.mjs) |
| Shared logic and tests | [Shared modules](../shared), [Node tests](../scripts), [browser tests](../tests) |

## Behaviors to preserve

- Requests made under one account must never write to a later account. The server compares library revisions and rejects stale writes. Android stores unsynced edits locally and surfaces conflicts.
- Account sync carries likes, playlists and recent tracks. A file reference on one device does not transfer audio to another device.
- Match a recording by artist, version and duration as well as title. Keep the saved record ID when attaching a portable provider ID.
- Verify privileges in the service. Hiding a control in React does not authorize an API or native operation.
- Cancel work, release media and stop microphone capture when a session ends.
