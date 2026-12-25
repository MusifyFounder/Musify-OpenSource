# Contributing to Musify

Contributions are welcome across Windows, Android, accessibility, documentation and test coverage. The renderer and local tests work without production credentials.

## Start small

1. Read [how the player works](docs/ARCHITECTURE.md) and the [development guide](docs/DEVELOPMENT.md). Search existing issues for the behavior you want to change.
2. For a bug, describe the platform, source type, reproduction steps and expected result. Discuss changes to permissions, storage formats or native interfaces before investing in a large implementation.
3. Fork the repository, create a short-lived branch from `main` and run `npm ci`.
4. Follow nearby code style. Add a regression test with synthetic data or explain the manual check.
5. Run `npm run lint`, `npm test`, `npm run build` and relevant UI or native checks. Stage intended files and run `npm run check:public`. Include results and untested platforms in your pull request.

## Good places to begin

| Task | Starting point | A useful result |
| --- | --- | --- |
| Improve keyboard navigation | [Track row](src/components/TrackRow.jsx) and [responsive tests](tests/responsive.spec.js) | A keyboard-only user can reach an action and return focus |
| Add recording identity cases | [Android tests](scripts/android-backend.test.mjs) | A synthetic original and remix stay distinct despite punctuation or script variants |
| Reproduce a layout issue | [Preview fixture](tests/docs-preview.spec.js) | A narrow viewport test demonstrates the issue without sharing a real account |

## Review process

Maintainers consider reproducibility, compatibility, account boundaries, test evidence and ongoing maintenance cost. A change may need device verification before merging. Explain how to undo a migration and how an older client handles a new field. Avoid large formatting changes alongside behavioral fixes.

Use fictional identities under `example.test`. Keep personal screenshots, music files, credentials, generated bundles and signing material out of commits. Include the source and license of any new asset or dependency.

By contributing original work you agree to provide it under the [MIT License](LICENSE). Preserve applicable notices for third-party work. Follow the [code of conduct](CODE_OF_CONDUCT.md) and [private security reporting process](SECURITY.md).
