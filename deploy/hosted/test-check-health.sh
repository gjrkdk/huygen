#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'kill "$server_pid" 2>/dev/null || true; rm -rf "$work"' EXIT

cat >"$work/server.py" <<'PY'
import http.server, pathlib, sys

work = pathlib.Path(sys.argv[1])

class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            once = work / "fail-once"
            if once.exists():
                once.unlink()
                status = 503
            else:
                status = int((work / "status").read_text())
            self.send_response(status)
            self.end_headers()
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        length = int(self.headers["Content-Length"])
        with (work / "messages").open("ab") as out:
            out.write(self.rfile.read(length) + b"\n")
        self.send_response(200)
        self.end_headers()

    def log_message(self, *args):
        pass

server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
(work / "port").write_text(str(server.server_port))
server.serve_forever()
PY

echo 200 >"$work/status"
python3 "$work/server.py" "$work" &
server_pid=$!
while [[ ! -s $work/port ]]; do sleep 0.1; done
port="$(<"$work/port")"

run_check() {
  : >"$work/messages"
  HUYGEN_URL="http://127.0.0.1:$port" TELEGRAM_API="http://127.0.0.1:$port" \
    TELEGRAM_BOT_TOKEN=token TELEGRAM_CHAT_ID=chat RETRY_DELAY=0 \
    "$here/check-health.sh" >/dev/null 2>&1
}

failures=0
expect() {
  if ! "$@"; then
    echo "FAIL: $*" >&2
    failures=$((failures + 1))
  fi
}
# shellcheck disable=SC2317
no_messages() { [[ ! -s $work/messages ]]; }
# shellcheck disable=SC2317
one_message() { [[ $(wc -l <"$work/messages") -eq 1 ]]; }

echo 200 >"$work/status"
run_check || true
expect no_messages

echo 503 >"$work/status"
run_check || true
expect one_message

: >"$work/messages"
(
  HUYGEN_URL="http://127.0.0.1:1" TELEGRAM_API="http://127.0.0.1:$port" \
    TELEGRAM_BOT_TOKEN=token TELEGRAM_CHAT_ID=chat RETRY_DELAY=0 \
    "$here/check-health.sh" >/dev/null 2>&1 || true
)
expect one_message

echo 200 >"$work/status"
touch "$work/fail-once"
run_check || true
expect no_messages

exit "$failures"
