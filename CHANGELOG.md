# Changelog

All notable changes to **Planners Form** are documented in this file.

## Unreleased

- **Zero-dependency archive extractor (`lib/archive.js`, ADR-0001)**: Replaced the third-party `tar` dependency and 281 Git-tracked `node_modules/` files with a built-in Node `node:zlib` + strict POSIX ustar/PAX (`x`/`g`) extractor. Enforces two-pass pre-write validation (400 MiB unpacked cap, rejects symlinks/hardlinks/device nodes/absolute paths/`..`/NUL bytes, skips `.git`/`.env`/`.venv`/`node_modules`/`*.pem`/`*.key`, no `chmod`).
- **Independent Review Dock (v3)**: Unbundled `vendor/review-dock` in favor of the standalone [`dsh-review-dock`](https://github.com/thePlannerIvan/dsh-review-dock) companion plugin (`install-dock` action) and aligned `catalog.json` to `planners-board`, `planners-note`, and exposed craft Skills (`sparkling`, `storytelling`, `slide-copy`, `keywords`, `planning-before-create-skill`).
- **Diagnostic credential scrubbing**: Fixed `scrub()` to redact multi-word `Authorization` / `Proxy-Authorization` headers (`Bearer`, `Basic`, `Token`, `Digest`), multi-segment `Cookie` / `Set-Cookie` headers, proxy URL embedded credentials (`http`/`https`/`socks*`), JSON-quoted credentials, and query parameters (`token`, `key`, `access_token`, `password`, `secret`).
- **Python environment probe & cache invalidation**: Replaced periodic `sync_playwright().start()` spawning in `environment()` with a lightweight `importlib.util.find_spec` check (`pptx`, `lxml`, `PIL`, `fitz`, `playwright`) plus Chromium executable verification, added single-flight probe deduplication, and invalidated the negative environment cache after `preparePython()` and install/repair transactions.
- **Self-update safety**: `selfUpdate()` and `recordSelfUpdate()` now ensure the plugin root directory exists before writing `state.json` (fixing cold-directory `ENOENT`) and share `install.lock` with `transaction()` to serialize state writes.
- **Repo hygiene**: Removed dead v2 maintenance scripts (`scripts/prepare-bundled-deps.mjs`, `scripts/snapshot-catalog.mjs`), removed stale `package-lock.json`, consolidated `RELEASE-0.*.md` into `CHANGELOG.md`, and synced `SECURITY.md`, `COMPATIBILITY.md`, `NOTICE`, and `DEVELOPMENT.md`.

## 0.2.0 (2026-10-20)

- **Latest-tracking installs**: Removed pinned revisions from `catalog.json` (schema 2). Installs and updates resolve `main` at action time via `lib/upstream.js` (git ref advertisement → commits Atom → REST API fallback), then download and verify by exact 40-char commit SHA. `repair` restores the recorded revision; `update-all` skips unreachable items instead of aborting the run.
- **Per-item update checks**: Update checks cover only installed Skills and the plugin itself, report per-item errors without blocking unrelated updates, and avoid unauthenticated GitHub REST API rate limits.
- **Plugin self-update**: Added Settings plugin version display (`version`, `commit`, latest release) and one-click `self-update` via DSH `pluginManager.installBundle` (falling back to a copyable agent update prompt when unavailable).
- **Copyable diagnostic prompt**: Added `POST {"action":"diagnose","kind":"fix"|"update"}` generating a redacted snapshot and structured agent repair/update prompt, deriving the DSH profile from the package install path when `DSH_PROFILE` env vars are absent.
- *(Historical)* Bundled Review Dock moved from 0.2.4 to 0.2.5 (subsequently unbundled in v3).

## 0.1.4 (2026-10-17)

- Restored compatibility on DSH `0.2.1-rc.1` by widening `peerDependencies["@deepseek-ai/dsh"]` and `engines.dsh` from exact `"0.2.0-rc.2"` to `"^0.2.0-rc.2"`.
- *(Historical)* Bundled Review Dock moved to 0.2.4 (symlinked surface path containment fix and 0.2.1 design tokens).

## 0.1.2 (2026-10-13)

- Fixed `failed to import` on direct GitHub URL installations where 0.1.1 lacked bundled runtime files.
- Added Git source archive import regression test (`test/source-install.test.mjs`).
- *(Historical)* Updated bundled `tar` to 7.5.22 (later replaced by zero-dependency `lib/archive.js`).

## 0.1.1 (2026-10-13)

- Initial public suite catalog with anonymous GitHub downloads for `sparkling`, `storytelling`, `slide-copy`, `video-craft`, and `video-idea-system` (later retired/replaced), plus companion dependency closure and DSH `0.2.0-rc.2` verification.
