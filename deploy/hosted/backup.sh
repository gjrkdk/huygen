#!/usr/bin/env bash
set -euo pipefail

# shellcheck source=deploy/hosted/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

name="nightly-$(date -u +%Y-%m-%dT%H%M%SZ)"

if ! grep --quiet --no-messages '^HUYGEN_VERSION=[0-9]' "$repo/.env"; then
  echo "Nothing to back up: no version of Huygen has been deployed yet."
  exit 0
fi

load_server_env
trap '[[ $? -eq 0 ]] || notify_telegram "The Huygen backup $name on $(hostname) failed. Read why with: journalctl -u huygen-backup"' EXIT
take_lock
back_up "$name"
