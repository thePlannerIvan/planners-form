# Compatibility record

Checked: 2026-12-09

## Current (post-0.2.0 / v3 hardening)

Planners Form is now **zero third-party runtime dependencies** and treats `dsh-review-dock` as an independent companion plugin:

- **Independent `dsh-review-dock` (≥ 0.4.0).** `vendor/review-dock` is unbundled. Planners Form detects `review_open` readiness from the DSH host and offers a one-click `install-dock` action (`github:thePlannerIvan/dsh-review-dock`) when `pluginManager` is exposed; otherwise users can run `dsh plugin add github:thePlannerIvan/dsh-review-dock` or rely on `planners-review-core`'s local browser fallback.
- **Zero-dependency archive extractor (`lib/archive.js`, ADR-0001).** Removed `tar` from `package.json` and removed all Git-tracked `node_modules/` files. Archives from `codeload.github.com` (`git archive`) are validated and extracted directly with Node built-in `node:zlib` + strict POSIX ustar/PAX (`x`/`g`) parsing (UTF-8 long paths, 400 MiB unpacked limit, pre-write rejection of symlinks/hardlinks/special files/traversal/NUL bytes, sensitive-path filtering, `noChmod`).
- **Hardened diagnostics, Python probe, and state locking.** `scrub()` redacts multi-word `Authorization`/`Proxy-Authorization`, `Cookie`/`Set-Cookie`, proxy URL credentials, and query secrets; `environment()` uses lightweight `importlib.util.find_spec` + Chromium binary existence checks with single-flight deduplication and explicit cache invalidation after `preparePython()` and transactions; `selfUpdate()` ensures the plugin root directory exists before writing `state.json` and shares `install.lock` with `transaction()`.
- **Catalog alignment.** Exposes `planners-board`, `planners-note`, `editor`, `planners-proposal`, `planners-bypage`, `planners-quali-box`, `planners-quanti-box`, `sparkling`, `storytelling`, `slide-copy`, `keywords`, `planning-before-create-skill`, and `video-craft`, with `planners-review-core` and `planners-fact-check` as managed foundations.

Verification performed on this branch (zero `node_modules`, no paid model requests):

| Check | Result |
|---|---|
| `npm run check` | all `lib/*.js` parse (`index`, `manager`, `archive`, `client`, `upstream`, `diagnostics`, `skill-discovery`) |
| `npm test` | 78 tests: 77 pass, 1 skipped (`DSH_TEST_RUNTIME` integration), 0 fail |
| Credential-scrubbing & archive-extraction property tests | 200 credential-scrubbing samples (zero leaks + idempotent); 15 randomized real `git archive --format=tar.gz` trees (>100B UTF-8 Chinese paths + sensitive filters) and 15 crafted malicious archives rejected before any disk write |
| Real Python probe | executed `find_spec` + Chromium executable probe under isolated `python3 -S` |
| Source pack & import (`test/source-install.test.mjs`) | verified zero `node_modules`, `npm pack --offline`, unpacked via `lib/archive.js`, imported `lib/index.js` cleanly |

## 0.2.0 — latest-tracking installs, self-update, diagnostic prompt (2026-10-20)

0.2.0 changed where versions come from and what the settings page can repair:

- **No pinned revisions.** `catalog.json` is metadata only (schema 2). Every install and update resolves the repository's current `main` commit at action time through `lib/upstream.js`: git's ref advertisement first, commits Atom second, REST API only as a last resort. The REST API's 60-requests-per-hour unauthenticated limit is no longer on the critical path; the previous behaviour produced `403` for every package behind a shared proxy.
- **Checks no longer block updates.** Checks cover only installed Skills plus the plugin itself, report per-item errors, and never gate `update`/`update-all`. A single unreachable repository skips that item instead of failing the whole run.
- **Plugin self-update.** When the host exposes the official `pluginManager` service, the settings page calls `installBundle('github:thePlannerIvan/planners-form#<sha>')`, which owns the pnpm call, the profile lock, the manifest/lock backup and HMR re-composition. Otherwise the page offers a copyable update prompt for the user's agent (`plugin_manager` tool or the application's bundled CLI). Desktop requires a restart for a fully applied update.
- **Diagnostic prompt.** `POST {"action":"diagnose","kind":"fix"|"update"}` returns a paste-ready prompt plus a redacted snapshot (plugin/profile/paths/environments/skills/job/network-facing errors). Credentials are scrubbed; absolute paths and recent logs are included by design because the user explicitly copies the text. The repair prompt ends with an email fallback to Lawyif@163.com for cases the agent cannot fix or optimization findings.
- **Profile discovered from the install path.** The plugin process does not inherit `DSH_PROFILE`/`DSH_PROFILE_DIR`; 0.2.0 derives the profile from `<…>/profiles/<name>/node_modules/…` (including pnpm virtual-store layouts) and falls back to scanning `$DSH_HOME/profiles`, so the prompt no longer reports `profile: unknown`/`mode: unknown`. A locally installed build that is newer than the latest release is reported as `ahead` (本地预览版) instead of looking updateable.
- *(Historical in 0.2.0; unbundled in v3)* 0.2.0 originally bundled Review Dock 0.2.5; it is now installed independently as `dsh-review-dock`.

Not yet verified live: an actual self-update against the running desktop host (needs a published newer commit and a restart), the bundled-CLI fallback path with sandbox approvals, and the diagnostic prompt being executed end-to-end by an agent. Those are recorded as follow-ups rather than claimed results.

## Release target: DSH 0.2.x

The release manifest declares `peerDependencies["@deepseek-ai/dsh"] = "^0.2.0-rc.2"` and `engines.dsh = "^0.2.0-rc.2"`. DSH's compatibility evaluator prefers `engines.dsh` when present and otherwise checks every `@deepseek-ai/dsh*` peer with prereleases participating in ranges, so 0.2.0-rc.2 and the rest of the 0.2 line are accepted while 0.3.0 is not. **0.1.3 declared the runtime back as an exact pin (`"0.2.0-rc.2"`), which is what made 0.2.1-rc.1 skip the whole bundle at profile load** — the plugin code was never the problem.

### 0.2.1-rc.1 live verification (2026-10-17)

The installed official DeepSeek Harness desktop application identifies itself as 0.2.1-rc.1; its bundled CLI reports the same version and the server runs on the application's bundled Node 24.21.0. A copy of the 0.1.3 tree with only the manifest change above was installed with `dsh plugin --profile probe add <dir> --offline` into an isolated DSH_HOME, then the Web app booted on the composed profile (no model API key, no paid request).

| Check | Result |
|---|---|
| Compatibility gate at profile load | `planners-form` + `planners-form-local-skills` rows present; nothing skipped |
| `GET /` | 303 to tokenized URL, cookie set; with cookie HTTP 200 (HTML) |
| `GET /api/planners-form` | HTTP 200; `reviewReady: true`, token present, 15 catalog rows, managed review-core |
| POST token + same-origin fence | 200 with token; 403 without token; 403 for `Sec-Fetch-Site: cross-site` |
| `POST {"action":"check"}` | HTTP 200; GitHub reachable and update detected |
| Review routes | `review.bridge` 200 (bytes = Core bridge), `review.page` 200 with bridge inlined, `surface`/`draft`/`write` 200 and files landed, `current`/`wake` 400 for missing session, unknown route 404 |
| Client bundle | HTTP 200 and contains the Planners Form page |
| Runtime errors | none; plugin apply did not trigger an install job |

Limits: the test reused an existing review-core through a read-only copy inside the isolated DSH_HOME, so a clean-machine GitHub codeload download is not part of this run; no UI click-through or screenshot; PPT Python/Chromium and video rendering tools are not exercised. The running `desktop` profile is owned by the Electron app and was not booted or modified by this test.

### 0.2.0-rc.2 record (2026-10-13)

The runtime was extracted from the installed official DeepSeek Harness desktop application's `app.asar` into an isolated temporary directory. Both its CLI and desktop-runtime package identify themselves as 0.2.0-rc.2. The server ran using the application's bundled Node, which reported 24.21.0.

The actual Planners Form `.tgz` was installed with this runtime's `dsh plugin --profile web add <tgz> --offline` into a new DSH_HOME. The CLI completed successfully and added the bundle automatically.

Live results:

| Check | Result |
|---|---|
| Official plugin compatibility evaluator | Accepted 0.2.0-rc.2 |
| Settings section | Planners Form appeared and rendered |
| Business name + invocation name | Both visible |
| Authenticated settings status | HTTP 200 |
| Same-origin repair action | HTTP 202, job completed |
| Review Bridge | HTTP 200, ReviewBridge code returned |
| Unknown route control | HTTP 404 |

The live test reused an existing review-core through a link inside the isolated DSH_HOME. This tests plugin/runtime integration; it does not prove GitHub download success on a clean machine. No model API key or paid model request was used, so generated-content feedback/wake end-to-end is not a claimed result.

## 0.2.1 alpha source check (historical)

Official tags checked: `dsh-v0.2.1-alpha.1`, `dsh-v0.2.1-alpha.2`. The settings contract file `packages/client/ui-settings/src/client/contract/slots.ts` had the identical Git blob SHA `d04ac21fa606fe4dc0af75dee0bae4b60fb299a7` in rc.2 and both alphas. That established only one interface's stability; it is superseded by the 0.2.1-rc.1 live verification above.

## Historical notes (0.1.x)

- **0.1.1**: Verified anonymous GitHub downloads of the initial public suite and 11-Skill dependency closure in an empty `DSH_HOME`. PPT Python/browser provisioning, Video Craft rendering tools, native desktop plugin-manager installation, and Windows remain separate validation areas.
- **0.1.2**: Added Git source archive import regression testing (`test/source-install.test.mjs`). (The bundled `tar` workaround introduced in 0.1.2 has since been replaced by zero-dependency `lib/archive.js`.)
- **0.1.3**: Switched Settings to read DSH's merged `skills.snapshot()` registry with a native filesystem provider and immediate catalog invalidation on install.
