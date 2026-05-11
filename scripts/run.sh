#!/usr/bin/env bash
# Suparv Team Bot launcher. Run by systemd --user unit.
# This script is intentionally simple — no daemonization, no PID writes here.
# systemd handles all of that. We just exec the bot in the foreground.

set -euo pipefail

cd "$(dirname "$0")/.."

# Sanity check the secrets file exists before we try to start.
SECRETS="${SUPARV_SECRETS_PATH:-$HOME/.openclaw/secrets/.env.local}"
if [[ ! -f "$SECRETS" ]]; then
  echo "FATAL: secrets file not found at $SECRETS" >&2
  exit 1
fi

# Refuse to start if it's world-readable.
PERMS=$(stat -c '%a' "$SECRETS")
if [[ "$PERMS" != "600" && "$PERMS" != "400" ]]; then
  echo "FATAL: $SECRETS has perms $PERMS; want 600 or 400" >&2
  exit 1
fi

# Hand off to the real entrypoint.
exec npx --no-install tsx src/index.ts
