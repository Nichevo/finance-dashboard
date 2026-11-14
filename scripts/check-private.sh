#!/bin/sh
# Blocks commits that could leak personal information.
#
#   sh scripts/check-private.sh          # check staged changes (used by the pre-commit hook)
#   sh scripts/check-private.sh --all    # check every tracked file
#
# Your personal blocklist (your name, email, sheet ID, account numbers, ...)
# lives OUTSIDE the repo, one entry per line, so the list itself is never committed:
#   $FINANCE_DASHBOARD_BLOCKLIST, or by default ~/.config/finance-dashboard/blocklist.txt
set -eu

mode="${1:-staged}"
blocklist="${FINANCE_DASHBOARD_BLOCKLIST:-$HOME/.config/finance-dashboard/blocklist.txt}"
fail=0

say() { printf '%s\n' "$*" >&2; }

# 1. Commit identity must be the GitHub noreply address.
email="$(git config user.email || true)"
case "$email" in
  *@users.noreply.github.com) ;;
  *)
    say "✗ git user.email is '$email'. Use your GitHub noreply address, e.g.:"
    say "    git config user.email <id>+<username>@users.noreply.github.com"
    fail=1 ;;
esac

# 2. No data or secret files, even if someone forces them past .gitignore.
if [ "$mode" = "--all" ]; then
  files="$(git ls-files)"
else
  files="$(git diff --cached --name-only --diff-filter=ACMR)"
fi
bad_files="$(printf '%s\n' "$files" | grep -Ei '\.(csv|tsv|xlsx?|ods|ofx|qif|pdf|pem|key|p12|jks|keystore)$|(^|/)\.env($|\.)|client_secret|service-account|credentials.*\.json' | grep -v '^\.env\.example$' || true)"
if [ -n "$bad_files" ]; then
  say "✗ These files look like data or secrets and must not be committed:"
  printf '%s\n' "$bad_files" | sed 's/^/    /' >&2
  fail=1
fi

# 3. Personal blocklist.
if [ -f "$blocklist" ]; then
  if [ "$mode" = "--all" ]; then
    content() { git ls-files -z | xargs -0 cat 2>/dev/null; git log --format='%an%n%ae%n%cn%n%ce%n%B'; }
  else
    content() { git diff --cached -U0 --no-color | grep '^+' | grep -v '^+++' || true; }
  fi
  while IFS= read -r term || [ -n "$term" ]; do
    term="$(printf '%s' "$term" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
    case "$term" in ''|'#'*) continue ;; esac
    if content | grep -qiF -- "$term"; then
      say "✗ Found a blocklisted term (entry starting '$(printf '%s' "$term" | cut -c1-2)…') in the changes."
      fail=1
    fi
  done < "$blocklist"
else
  say "! No personal blocklist at $blocklist (see SECURITY.md). Skipping that check."
fi

# 4. Secret scanner, if installed.
if command -v gitleaks >/dev/null 2>&1; then
  if [ "$mode" = "--all" ]; then
    gitleaks git --no-banner --redact . >&2 || fail=1
  else
    gitleaks git --pre-commit --staged --no-banner --redact . >&2 || fail=1
  fi
else
  say "! gitleaks is not installed; CI will still scan on push (see SECURITY.md)."
fi

if [ "$fail" -ne 0 ]; then
  say "Commit blocked by scripts/check-private.sh."
  exit 1
fi
