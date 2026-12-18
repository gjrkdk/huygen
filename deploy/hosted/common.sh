# shellcheck shell=bash

hosted=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd "$hosted/../.." && pwd)
server_env=/etc/huygen/server.env
backups=/var/backups/huygen

compose() {
  docker compose --project-name huygen --project-directory "$repo" \
    --file "$repo/compose.yaml" --file "$hosted/compose.yaml" "$@"
}

load_server_env() {
  if [[ ! -r $server_env ]]; then
    echo "$server_env is missing; run setup.sh and fill it in." >&2
    exit 1
  fi
  set -a
  # shellcheck source=/dev/null
  source "$server_env"
  set +a
}

require() {
  local name
  for name in "$@"; do
    if [[ -z ${!name:-} ]]; then
      echo "Set $name in $server_env." >&2
      exit 1
    fi
  done
}

take_lock() {
  exec 9>/run/lock/huygen.lock
  flock 9
}

notify_telegram() {
  local text="$1"
  echo "$text" >&2
  if [[ -z ${TELEGRAM_BOT_TOKEN:-} || -z ${TELEGRAM_CHAT_ID:-} ]]; then
    echo "No message sent: TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set." >&2
    return 0
  fi
  curl --silent --show-error --fail --max-time 20 --output /dev/null \
    --data-urlencode "chat_id=$TELEGRAM_CHAT_ID" --data-urlencode "text=$text" \
    "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/sendMessage" ||
    echo "Sending the message to Telegram failed." >&2
}

back_up() {
  local name="$1" file
  require BACKUP_BUCKET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_DEFAULT_REGION
  file="$backups/$name.dump"
  install --directory --mode=700 "$backups"
  compose up --detach --wait postgres
  compose exec -T postgres pg_dump --username=huygen --dbname=huygen --format=custom >"$file.partial"
  mv "$file.partial" "$file"
  aws s3 cp --only-show-errors "$file" "s3://$BACKUP_BUCKET/$name.dump"
  find "$backups" -name '*.dump*' -mtime +7 -delete
  echo "Backed up to $file and s3://$BACKUP_BUCKET/$name.dump"
}
