#!/usr/bin/env bash
# Start the macOS app with a clean home and wait until its window has loaded the UI: the
# WebView is connected to the app's own server. That proves the bundle, WKWebView and the
# server all start.
#
#   packaging/verify/desktop-macos.sh JSONBro.app [FILE]
set -euo pipefail

app=$(cd "${1:?usage: $0 <JSONBro.app> [file]}" && pwd)
file=${2:-$(cd "$(dirname "$0")/../.." && pwd)/examples/order.json}
timeout=${SMOKE_TIMEOUT:-60}

home=$(mktemp -d)
log=$home/app.log
HOME=$home XDG_CONFIG_HOME=$home/config XDG_STATE_HOME=$home/state \
    "$app/Contents/MacOS/jsonbro-gui" "$file" >"$log" 2>&1 &
pid=$!
# shellcheck disable=SC2329 # run by the trap
cleanup() {
    kill "$pid" 2>/dev/null || true
    wait 2>/dev/null || true
    rm -rf "$home"
}
trap cleanup EXIT

for _ in $(seq $((timeout * 2))); do
    port=$(lsof -nP -a -p "$pid" -iTCP -sTCP:LISTEN 2>/dev/null |
        grep -oE '127\.0\.0\.1:[0-9]+' | head -n 1 | cut -d: -f2 || true)
    if [ -n "$port" ] && [ -n "$(lsof -nP -iTCP:"$port" -sTCP:ESTABLISHED 2>/dev/null)" ]; then
        echo "OK: the window loaded the UI from 127.0.0.1:$port"
        exit 0
    fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.5
done
echo "::error::the window did not load the UI" >&2
cat "$log" >&2
exit 1
