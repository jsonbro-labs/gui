#!/usr/bin/env bash
# Start the app on a virtual display and wait until its window has loaded the UI: the
# WebView is connected to the app's own server. That proves GTK, WebKitGTK and its helper
# processes all start on this system.
#
#   packaging/verify/desktop-linux.sh COMMAND [FILE]
#
# COMMAND is jsonbro-gui, an AppImage's AppRun or an installed wrapper. Needs xvfb-run,
# setsid, ss (iproute) and pgrep.
set -euo pipefail

command=${1:?usage: $0 <command> [file]}
file=${2:-$(cd "$(dirname "$0")/../.." && pwd)/examples/order.json}
timeout=${SMOKE_TIMEOUT:-60}

home=$(mktemp -d)
log=$home/app.log
# shellcheck disable=SC2329 # run by the trap
cleanup() {
    # The app, its WebKit processes and Xvfb: the whole process group.
    [ -n "${pid:-}" ] && kill -- "-$pid" 2>/dev/null || true
    wait 2>/dev/null || true
    rm -rf "$home"
}
trap cleanup EXIT

# A clean home, and no D-Bus session.
HOME=$home XDG_CONFIG_HOME=$home/.config XDG_STATE_HOME=$home/.local/state NO_AT_BRIDGE=1 \
    setsid xvfb-run -a -s '-screen 0 1600x1000x24' "$command" "$file" >"$log" 2>&1 &
pid=$!

# The server's port: the loopback socket a process of this app listens on.
port=
for _ in $(seq $((timeout * 5))); do
    if ! kill -0 "$pid" 2>/dev/null; then
        echo "::error::the app ended early" >&2
        cat "$log" >&2
        exit 1
    fi
    if [ -z "$port" ]; then
        for app in $(pgrep -g "$pid" 2>/dev/null); do
            port=$(ss -Hltnp 2>/dev/null | grep -E "pid=$app," |
                grep -oE '127\.0\.0\.1:[0-9]+' | head -n 1 | cut -d: -f2 || true)
            [ -z "$port" ] || break
        done
    fi
    if [ -n "$port" ] && [ "$(ss -Htn state established "( sport = :$port )" | wc -l)" -gt 0 ]; then
        # It must not fall over right after.
        sleep 2
        kill -0 "$pid" 2>/dev/null || { echo "::error::the app ended after it loaded the UI" >&2; cat "$log" >&2; exit 1; }
        echo "OK: the window loaded the UI from 127.0.0.1:$port"
        grep -iE 'error|warn' "$log" | head -n 20 || true
        exit 0
    fi
    sleep 0.2
done
echo "::error::the window did not load the UI in ${timeout}s (port: ${port:-none})" >&2
cat "$log" >&2
exit 1
