# Security

Report vulnerabilities privately to Lawyif@163.com. Include the Planners Form version, DSH version, operating system, reproduction steps and impact; do not include live credentials or private project files in public issues.

Planners Form installs Skill code from the repositories listed in `catalog.json`. Checking updates is read-only; applying an install or update is explicit, resolves the repository's current `main` commit through `lib/upstream.js` (git ref advertisement first, commits Atom feed second, REST API last resort), and downloads the tarball by that exact 40-character commit SHA from `codeload.github.com`. `repair` restores the previously recorded commit SHA rather than upgrading. An upstream update is not a suite-wide compatibility certification.

Downloaded archives are validated and extracted by the built-in zero-dependency POSIX ustar/PAX extractor (`lib/archive.js` on Node's `node:zlib`) with two-pass pre-write validation: symlinks, hardlinks, device nodes, FIFOs, unknown entry types, absolute paths, `..` traversal, backslashes, NUL bytes, and archives exceeding 400 MiB unpacked are rejected before any file is written to disk. Sensitive paths (`.git`, `.env`, `.venv`, `node_modules`, `*.pem`, `*.key`) are skipped and untrusted tar permission bits are not applied (`noChmod`).

Diagnostic snapshots scrub credential-shaped values—including `Authorization` / `Proxy-Authorization` headers, `Cookie` / `Set-Cookie`, proxy URL userinfo, query parameters, and key-value secrets—before rendering prompts.

Keep DSH and review services local or protected by DSH's access controls. Review pages and installed Skills may work with local project files. Only install repositories and updates you trust.

API credentials, local environments and project materials are not part of this repository or its release archives. See `COMPATIBILITY.md` for the tested runtime and remaining platform limitations.
