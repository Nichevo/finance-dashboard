# Notes for Claude

- Read SECURITY.md first. Never write real financial data, the owner's name or email,
  the spreadsheet ID, the OAuth client ID or the custom domain into any file, commit message,
  PR title/description or comment. Pull request descriptions credit the GitHub username only.
- Commit as the GitHub username with the GitHub noreply email (see SECURITY.md).
- Use only the generated fake data in `src/sample/` for tests, examples and screenshots.
- Calculations live in `src/model/` as pure functions of (data, assumptions) with tests.
  Adjustable inputs are `AssumptionDef`s; the UI renders sliders from them.
- Before pushing: `npm test`, `npm run build`, `sh scripts/check-private.sh --all`.
