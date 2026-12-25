# Release checklist

## Source

1. Review the changes from a clean checkout. Check [notices](../THIRD_PARTY_NOTICES.md), ownership of assets, contributor permissions and public configuration.
2. Run `npm ci`, `npm run check:public`, `npm run lint`, `npm test`, `npm run test:ui`, `npm run build` and `npm run build:android:web`. Check `npm audit` and document unresolved advisories. Use an isolated database for integration checks.
3. Test account changes, offline library access, provider errors and playback handoffs. Record devices, OS versions, versions of clients and skipped checks.
4. Update [the change log](../CHANGELOG.md). Align Windows version metadata in the package and lockfile. Android has its own `versionName` and increasing `versionCode` in [Gradle](../android/app/build.gradle).
5. Tag the reviewed commit only when it represents a real release. Publish release notes with changes, known limitations, migration steps and test evidence.

## Binary distribution

The CI workflow does not sign or publish installers. Keep signing credentials in a protected release environment. Do not run untrusted pull request code with signing credentials.

- **Windows** — Set matching HTTPS `VITE_API_URL` and `MUSIFY_API_URL`, configure `VITE_SOCIAL_URL`, and set `MUSIFY_RELEASE=1`. Run `npm run build:win` followed by `npm run audit:win`. Verify the installer signature independently. Inspect FFmpeg, runtime notices and the packaged archive.
- **Android** — Set public HTTPS origins for cloud access and export the four `ANDROID_KEYSTORE_*` and `ANDROID_KEY_*` signing variables in the [template](../.env.example). Run `npm run android:release`. The script verifies the APK signature and writes `releases/android/Musify.apk`. Verify the expected certificate and update path on a device.
- **Both** — Inspect final files for secrets, private endpoints, sample accounts, personal assets and unwanted integrations. Check licensing and provider requirements, include required source and notices, and publish checksums. Keep private keys and local logs out of release archives.

The desktop and mobile clients depend on a separately deployed API. Verify backward compatibility and a rollback path before updating that service.
