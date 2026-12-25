# Third-party software and content

The [MIT License](LICENSE) applies to original Musify code. Dependency licenses remain in effect. This source repository does not include an FFmpeg executable, installers or a music collection. This inventory is a starting point for release review.

## Distribution review

| Component | Where it appears | What to review |
| --- | --- | --- |
| [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) | Runtime npm dependency with GPL-3.0-or-later metadata. The install script obtains a platform binary. [MP3 export](electron/downloadSong.cjs) executes it separately | The Windows builder unpacks this dependency. The inspected Windows binary ships with GPLv3 text. Record exact version, configuration, source, patches, notices and required source delivery before shipping any binary. Check the [FFmpeg license guidance](https://ffmpeg.org/legal.html) |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp#license) | Optional external executable. Windows can fetch an upstream build at runtime | Review the specific build and bundled dependencies if redistributing. Runtime download and local PATH behavior are in [the manager](server/ytDlp.mjs) |
| Electron, Chromium and Node.js | Windows runtime | Retain runtime license files and Chromium third-party notices from the exact packaged version |
| Capacitor, AndroidX and Google libraries | Android client | Collect notices from the release dependency graph. Check SDK and service terms for the target build |
| [Gradle](https://github.com/gradle/gradle/blob/master/LICENSE) | Wrapper scripts and JAR | Apache-2.0. Retain upstream notices when updating the wrapper |
| React, Vite, Tailwind, Lucide, Socket.IO, MongoDB drivers and other packages | Build tools, renderer and server | Inspect the [lockfile](package-lock.json) and licenses from installed packages. Include notices for code actually shipped, including bundled UI code |

The former `play-dl` integration and its transitive `play-audio` package were removed from the public source. The Windows FFmpeg review remains open. Publishing the original source under MIT does not resolve binary distribution obligations.

## Release evidence

For every intended target, save the exact source commit and lockfile, the output of `npm ls --all`, the Gradle release dependency report where applicable and an inventory of the final archive. Reconcile license metadata with actual license files. Include all required notices and corresponding source materials with the release. Obtain specialist review if distribution obligations are unclear.

Artwork, recordings, lyrics, provider names and trademarks belong to their respective owners. No provider affiliation or content redistribution rights are implied. Use your own credentials, identifiers and authorized media. Check provider policies before enabling an integration in a hosted or distributed build. The README preview uses generated artwork and fictional entries.
