# Configuration and data flows

[Development guide](DEVELOPMENT.md) · [Security policy](../SECURITY.md)

Start with [.env.example](../.env.example). Store real values in an ignored `.env` or in your deployment's secret manager. A client can read values bundled into the renderer, APK or desktop app. Never prefix credentials with `VITE_`.

| Feature | Configuration |
| --- | --- |
| Browser preview and fixture tests | No secrets or database |
| Accounts and library | `MONGODB_URI` with a dedicated database. `MONGODB_DATABASE` overrides the API database. Standalone servers also need `JWT_SECRET` and `TOKEN_ENCRYPTION_KEY` |
| Service URLs | `VITE_API_URL` and `VITE_SOCIAL_URL`. Use the same API origin for `MUSIFY_API_URL` on Electron. Android release builds can override them with `VITE_ANDROID_API_URL` and `VITE_ANDROID_SOCIAL_URL` |
| Desktop Google login | Server-side `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and exact registered `GOOGLE_CALLBACK_URL`. Restrict `OAUTH_APP_REDIRECTS` to supported clients |
| Android Google login | Enable `GOOGLE_ANDROID_ENABLED` and set a Web audience in `GOOGLE_ANDROID_WEB_CLIENT_ID`. Register the Android application ID and signing certificate with your provider |
| Administration | Set `MUSIFY_ADMIN_EMAIL` in the API environment before startup. Leave blank to disable. The account must sign in with Google and have a verified email. Configure before creating users |
| Public Spotify links | Import metadata without a Spotify app secret. Legacy OAuth support is optional |
| Android title discovery | Set `YOUTUBE_DATA_API_KEY` on the server for the optional `/catalog/youtube` metadata route. Restrict the key to the required service. Audius and local search work separately |
| Voice and AI | Optional server-side `GROQ_API_KEY` or `OPENAI_API_KEY`, with `AI_MODEL` for text features. Voice access depends on the user plan |
| Calls | `TURN_URLS` with `TURN_SECRET` or `TURN_USERNAME` and `TURN_PASSWORD` for your relay |
| Desktop presence | Optional public `DISCORD_RPC_CLIENT_ID` for your application. No bot token |
| Native signing | Supply signing variables to the release process only. Keep keystores outside the repository |

Generate independent server secrets locally. The first line is the JWT secret and the second is the encryption key. Protect the output and retain the keys securely across restarts.

```sh
node -e "const {randomBytes}=require('node:crypto'); console.log(randomBytes(48).toString('base64url')); console.log(randomBytes(32).toString('base64'))"
```

## Hosting

The [Render blueprint](../render.yaml) is an optional starting point for an Android account service. Choose your own service name, supply fresh secrets and configure allowed origins. Automatic deployment is disabled.

- Set `ALLOWED_ORIGINS` to the actual client origins. Use HTTPS for remote clients. Enable `TRUST_PROXY=1` only when behind the intended single trusted proxy.
- `SOCIAL_SHARED_PORT=1` attaches Socket.IO to the API listener. Route WebSocket upgrades to that listener.
- `MUSIFY_ACCOUNT_SERVICE_ONLY=1` disables general media resolution, search and proxy routes. Account, social and optional catalog routes remain available. This mode cannot serve as a full browser media backend.
- Check `/health` and verify an isolated test account can sign in, save a playlist and reload it. Check OAuth, playback and background behavior separately.

## Privacy considerations

- Local state includes playback position, device preferences and cached library metadata. Android uses SQLite and Preferences. Sessions use Android Keystore-backed storage, Electron safe storage or browser session storage.
- The service stores profile, session and library records. Social features add friend, group and message data. Plan backups, access, deletion and retention before inviting users.
- Providers can receive search terms, recording IDs, artwork requests, lyrics queries and connection metadata. Windows may install a verified yt-dlp binary at runtime.
- Enabling the microphone may send utterances through the configured transcription service or the browser's speech service. Lyrics translation can send lyric text to an AI provider. WebRTC calls may expose network addresses to peers or relay operators. Discord presence can share listening activity.
- Explain these choices to users of your deployment. This guide describes software behavior. Each operator is responsible for its own privacy policy.
