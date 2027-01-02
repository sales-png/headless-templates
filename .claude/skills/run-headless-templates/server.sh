#!/usr/bin/env bash
# server.sh start|stop - mock Wix API (:4443) plus `next dev` (:3000).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
unit=$(cd "$here/../../.." && pwd)
run=/tmp/run-headless-templates
export MOCK_WIX_PORT=${MOCK_WIX_PORT:-4443}
port=${PORT:-3000}

stop() {
  for pidfile in "$run"/*.pid; do
    [ -e "$pidfile" ] || continue
    # Each server leads its own process group, so this also ends next's children.
    kill -- "-$(cat "$pidfile")" 2>/dev/null || true
    rm -f "$pidfile"
  done
}

wait_for() { # name url log
  for _ in $(seq 90); do
    curl -ksf --noproxy localhost,127.0.0.1 -o /dev/null "$2" && return
    sleep 1
  done
  echo "$1 did not come up; last lines of $3:" >&2
  tail -20 "$3" >&2
  stop
  exit 1
}

case "${1:-}" in
  start)
    mkdir -p "$run"
    stop
    sleep 1
    for p in "$MOCK_WIX_PORT" "$port"; do
      if (exec 3<>"/dev/tcp/127.0.0.1/$p") 2>/dev/null; then
        echo "port $p is already in use by something else" >&2
        exit 1
      fi
    done
    [ -e "$run/key.pem" ] || openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
      -subj /CN=www.wixapis.com -keyout "$run/key.pem" -out "$run/cert.pem" 2>/dev/null
    cd "$unit"
    setsid node "$here/mock-wix.mjs" "$run/key.pem" "$run/cert.pem" >"$run/mock.log" 2>&1 &
    echo $! >"$run/mock.pid"
    NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_WIX_CLIENT_ID=mock-client-id \
      NODE_OPTIONS="--require $here/redirect-wix.cjs" \
      setsid node node_modules/next/dist/bin/next dev -p "$port" >"$run/next.log" 2>&1 &
    echo $! >"$run/next.pid"
    wait_for "mock Wix" "https://127.0.0.1:$MOCK_WIX_PORT/mock/logout?returnTo=/" "$run/mock.log"
    wait_for "next dev" "http://localhost:$port/" "$run/next.log"
    echo "ready: http://localhost:$port (logs in $run)"
    ;;
  stop) stop ;;
  *) echo "usage: $0 start|stop" >&2; exit 2 ;;
esac
