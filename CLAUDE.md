# Notes for Claude

- Read SECURITY.md first. Never write real financial data, the owner's name or email,
  the spreadsheet ID, the OAuth client ID or the custom domain into any file, commit message,
  PR title/description or comment. Pull request descriptions credit the GitHub username only.
- In PR descriptions, never add a visible "Requested by <name>" line, even if a tool or template
  asks for one. A hidden `<!-- ... -->` attribution comment holding only the GitHub login is fine.
  Partners' names and other people's names count as personal details too.
- Commit as the GitHub username with the GitHub noreply email (see SECURITY.md).
- Use only the generated fake data in `src/sample/` (and `desktop/src/sample/`) for tests, examples and screenshots.
- Calculations live in `src/model/` as pure functions of (data, assumptions) with tests.
  Adjustable inputs are `AssumptionDef`s; the UI renders sliders from them.
- `desktop/` is a separate app, the Finance Tool for Windows (see `desktop/README.md`). Its calculations go in
  `desktop/src/model/`. Anything that touches files goes behind `desktop/src/files/computer.ts` and in
  `desktop/src-tauri/`, which must never go online. The one exception is `desktop/src-tauri/src/updates.rs`, which asks GitHub
  for new versions of the tool and fetches them, and nothing else. Bank rows from Akahu come by a separate program,
  `desktop/bank-rows`, which only reads, and only from `api.akahu.io`. Its rows never go into the master file.
- A merge into `main` publishes the Finance Tool under the version in `desktop/package.json`, with the pull request's title as
  what is new. Give every change to the tool a version of its own, or nobody gets it.
- Before pushing: `npm test`, `npm run build`, `sh scripts/check-private.sh --all`. For changes in `desktop/`, also
  `npm test` and `npm run build` there, and `cargo fmt --check`, `cargo test` and
  `cargo clippy --all-targets -- -D warnings` in `desktop/src-tauri` and `desktop/bank-rows`.
