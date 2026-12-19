#!/usr/bin/env bash
set -euo pipefail

url="${HUYGEN_URL:?Set HUYGEN_URL to the address of the hosted version}"
retry_delay="${RETRY_DELAY:-60}"
telegram_api="${TELEGRAM_API:-https://api.telegram.org}"

healthy() {
  curl --silent --fail --max-time 10 --output /dev/null "${url%/}/health"
}

if healthy; then
  echo "Healthy."
  exit 0
fi

echo "The first check of ${url%/}/health failed; checking again in $retry_delay seconds." >&2
sleep "$retry_delay"

if healthy; then
  echo "Healthy on the second check."
  exit 0
fi

echo "The second check failed too." >&2
curl --silent --fail --max-time 20 \
  --data-urlencode "chat_id=${TELEGRAM_CHAT_ID:?Set TELEGRAM_CHAT_ID}" \
  --data-urlencode "text=Huygen at ${url%/} failed its health check twice in a row." \
  "$telegram_api/bot${TELEGRAM_BOT_TOKEN:?Set TELEGRAM_BOT_TOKEN}/sendMessage" >/dev/null
exit 1
