#!/usr/bin/env bash
set -Eeuo pipefail

# shellcheck source=deploy/hosted/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

export DEBIAN_FRONTEND=noninteractive
packages=(ca-certificates curl git openssh-server openssl ufw unattended-upgrades unzip)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
changes=0

changed() {
  echo "changed: $1"
  changes=$((changes + 1))
}

fail() {
  echo "$1" >&2
  exit 1
}

install_file() {
  local source="$1" target="$2" mode="$3" owner="${4:-root}"
  if cmp --silent "$source" "$target" &&
    [[ $(stat --format='%a %U' "$target") == "${mode#0} $owner" ]]; then
    return 1
  fi
  install -D --mode="$mode" --owner="$owner" --group="$owner" "$source" "$target"
  changed "$target"
}

render() {
  sed "s|@HOSTED@|$hosted|g" "$hosted/$1" >"$work/$1"
  echo "$work/$1"
}

check_preconditions() {
  [[ $EUID -eq 0 ]] || fail "Run setup.sh as root, for example with sudo."
  grep --quiet '^ID=ubuntu$' /etc/os-release || fail "setup.sh is for Ubuntu."
  local path
  for path in "$repo" "$repo/deploy" "$hosted" "$hosted"/*.sh; do
    if [[ $(stat --format=%u "$path") != 0 || -n $(find "$path" -maxdepth 0 -perm /022) ]]; then
      fail "$path must belong to root and be writable only by root, because the user deploy runs update.sh as root."
    fi
  done
  local admin_keys=/root/.ssh/authorized_keys
  if [[ -n ${SUDO_USER:-} ]]; then
    admin_keys="$(getent passwd "$SUDO_USER" | cut --delimiter=: --fields=6)/.ssh/authorized_keys"
  fi
  if [[ ! -s /root/.ssh/authorized_keys && ! -s $admin_keys ]]; then
    fail "No SSH key to sign in with: add one to $admin_keys before setup.sh turns off passwords."
  fi
}

install_packages() {
  local missing=() package
  for package in "${packages[@]}"; do
    dpkg-query --show --showformat="\${Status}" "$package" 2>/dev/null | grep --quiet 'install ok installed' ||
      missing+=("$package")
  done
  if ((${#missing[@]} > 0)); then
    apt-get update -qq
    apt-get install --yes -qq "${missing[@]}" >/dev/null
    changed "installed ${missing[*]}"
  fi
}

install_docker() {
  if ! docker compose version >/dev/null 2>&1; then
    install --directory --mode=0755 /etc/apt/keyrings
    curl --fail --silent --show-error --location https://download.docker.com/linux/ubuntu/gpg --output /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    local codename
    codename=$(sed --quiet 's/^VERSION_CODENAME=//p' /etc/os-release)
    printf 'Types: deb\nURIs: https://download.docker.com/linux/ubuntu\nSuites: %s\nComponents: stable\nSigned-By: /etc/apt/keyrings/docker.asc\n' \
      "$codename" >/etc/apt/sources.list.d/docker.sources
    apt-get update -qq
    apt-get install --yes -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
    changed "installed Docker"
  fi
  if ! systemctl is-enabled --quiet docker || ! systemctl is-active --quiet docker; then
    systemctl enable --now docker
    changed "started Docker"
  fi
}

install_aws_cli() {
  if aws --version 2>/dev/null | grep --quiet '^aws-cli/2'; then
    return
  fi
  curl --fail --silent --show-error --location "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip" --output "$work/awscli.zip"
  unzip -q "$work/awscli.zip" -d "$work"
  "$work/aws/install" --update >/dev/null
  changed "installed the AWS CLI"
}

configure_firewall() {
  local wanted=$'ufw allow 22/tcp\nufw allow 80/tcp\nufw allow 443/tcp' status
  status=$(ufw status verbose)
  if [[ $(ufw show added | tail --lines=+2) == "$wanted" ]] &&
    grep --quiet '^Status: active' <<<"$status" &&
    grep --quiet 'deny (incoming), allow (outgoing)' <<<"$status"; then
    return
  fi
  ufw --force reset >/dev/null
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  ufw allow 22/tcp >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
  changed "firewall lets in only 22, 80 and 443"
}

harden_ssh() {
  if install_file "$hosted/sshd.conf" /etc/ssh/sshd_config.d/00-huygen.conf 0644; then
    install --directory --mode=0755 /run/sshd
    sshd -t
    systemctl try-reload-or-restart ssh
  fi
}

enable_security_updates() {
  install_file "$hosted/auto-upgrades.conf" /etc/apt/apt.conf.d/20auto-upgrades 0644 || true
}

create_env_files() {
  if [[ ! -e $server_env ]]; then
    install -D --mode=600 "$hosted/server.env.example" "$server_env"
    chmod 700 "$(dirname "$server_env")"
    changed "$server_env, to fill in"
  fi
  if [[ ! -e $repo/.env ]]; then
    sed --expression="s|^BETTER_AUTH_SECRET=$|BETTER_AUTH_SECRET=$(openssl rand -base64 32)|" \
      --expression="s|^POSTGRES_PASSWORD=$|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" \
      "$hosted/.env.example" >"$work/app.env"
    install --mode=600 "$work/app.env" "$repo/.env"
    changed "$repo/.env with a new secret and database password, to fill in"
  fi
}

create_deploy_user() {
  if ! id deploy >/dev/null 2>&1; then
    useradd --create-home --shell /bin/bash --password '*' deploy
    changed "user deploy"
  fi
  local sudoers="$work/sudoers"
  printf 'deploy ALL=(root) NOPASSWD: %s/update.sh\n' "$hosted" >"$sudoers"
  visudo --check --quiet --file="$sudoers"
  install_file "$sudoers" /etc/sudoers.d/huygen-deploy 0440 || true

  load_server_env
  if [[ -z ${DEPLOY_SSH_PUBLIC_KEY:-} ]]; then
    echo "Set DEPLOY_SSH_PUBLIC_KEY in $server_env and run setup.sh again to let the deploy workflow in."
    return
  fi
  local keys="$work/authorized_keys"
  printf 'restrict,command="sudo -n %s/update.sh \\"%s\\"" %s\n' "$hosted" "\$SSH_ORIGINAL_COMMAND" "$DEPLOY_SSH_PUBLIC_KEY" >"$keys"
  if [[ ! -d ~deploy/.ssh ]]; then
    install --directory --mode=700 --owner=deploy --group=deploy ~deploy/.ssh
  fi
  install_file "$keys" ~deploy/.ssh/authorized_keys 0600 deploy || true
}

schedule_backup() {
  local units=0
  install_file "$(render huygen-backup.service)" /etc/systemd/system/huygen-backup.service 0644 && units=1
  install_file "$hosted/huygen-backup.timer" /etc/systemd/system/huygen-backup.timer 0644 && units=1
  if ((units)); then
    systemctl daemon-reload
  fi
  if ! systemctl is-enabled --quiet huygen-backup.timer || ! systemctl is-active --quiet huygen-backup.timer; then
    systemctl enable --now huygen-backup.timer
    changed "nightly backup timer"
  fi
}

check_preconditions
install_packages
install_docker
install_aws_cli
configure_firewall
harden_ssh
enable_security_updates
create_env_files
create_deploy_user
schedule_backup

if ((changes == 0)); then
  echo "Nothing to change."
else
  echo "Changed $changes things."
fi
