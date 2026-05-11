#!/bin/bash
# scripts/push.sh — Safe push to origin.
#
# Workflow:
#   1. Runs a secret scan on staged + tracked content.
#   2. Runs typecheck.
#   3. Pushes to origin/main (auth via ~/.openclaw/secrets/git-credential-suparv.sh).
#
# Usage:
#   ./scripts/push.sh                    # push current branch to origin/<same-name>
#   ./scripts/push.sh feature-branch     # push a specific branch

set -euo pipefail

REPO_ROOT=$(git rev-parse --show-toplevel)
cd "$REPO_ROOT"

BRANCH="${1:-$(git rev-parse --abbrev-ref HEAD)}"

echo "🔍 Secret scan on tracked files…"
# Patterns: real-looking Slack/Anthropic/GitHub tokens.
# Excludes .env.example (intentional placeholders) and README (instructions).
SECRET_PATTERN='(xoxb-[A-Za-z0-9]{20,}|xapp-[A-Za-z0-9]{20,}|sk-ant-[A-Za-z0-9]{20,}|skNew[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16})'
if git grep -nE "$SECRET_PATTERN" -- ':!.env.example' ':!README.md' ':!scripts/push.sh' 2>/dev/null; then
  echo "❌ Possible secret(s) found in tracked files. ABORTING push."
  echo "   Rotate the leaked token immediately, then scrub history before retrying."
  exit 1
fi
echo "✅ No real-looking tokens in tracked files."

echo "🔧 Typecheck…"
npm run typecheck

echo "🚀 Pushing $BRANCH → origin/$BRANCH…"
git push -u origin "$BRANCH"

echo "✅ Done."
