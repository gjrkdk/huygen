#!/usr/bin/env bash
set -Eeuo pipefail

# shellcheck source=deploy/hosted/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

name="nightly-$(date -u +%Y-%m-%dT%H%M%SZ)"

load_server_env
trap '[[ $? -eq 0 ]] || notify_telegram "The Huygen backup $name on $(hostname) failed. Read why with: journalctl -u huygen-backup"' EXIT
take_lock
back_up "$name"
