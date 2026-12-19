#!/usr/bin/env bash
set -euo pipefail

# shellcheck source=deploy/hosted/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

version="${1:-}"
if [[ ! $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Usage: update.sh <version>, such as 0.2.0" >&2
  exit 2
fi

set_env_value() {
  local key="$1" value="$2" file="$repo/.env"
  if grep --quiet "^$key=" "$file"; then
    sed --in-place "s/^$key=.*/$key=$value/" "$file"
  else
    printf '%s=%s\n' "$key" "$value" >>"$file"
  fi
}

progress() {
  step="$1"
  echo "Update to $version: $step"
}

step="starting"
load_server_env
backup="before-$version-$(date -u +%Y-%m-%dT%H%M%SZ)"
trap '[[ $? -eq 0 ]] || notify_telegram "Updating Huygen on $(hostname) to $version stopped while $step. The backup before the update, if it was made, is $backup in $backups and S3, for a manual restore."' EXIT
take_lock
export HUYGEN_VERSION="$version"

progress "backing up"
back_up "$backup"

progress "checking out v$version"
git -C "$repo" fetch --quiet --force --tags origin
git -C "$repo" checkout --quiet --detach "v$version"

progress "pulling $version and its services"
compose pull --quiet

progress "setting the version"
set_env_value HUYGEN_VERSION "$version"

progress "waiting until $version is healthy"
compose up --detach --wait --wait-timeout 300 --remove-orphans

echo "Huygen $version is running and healthy."
