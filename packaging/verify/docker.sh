#!/usr/bin/env bash
# Use the Docker image as its documentation says, and check who gets an answer, that the
# history outlives the container, and that `docker stop` ends it at once.
#
#   packaging/verify/docker.sh IMAGE
#
# Needs Docker, curl and python3. Leaves nothing behind.
set -euo pipefail

image=${1:?usage: $0 <image>}
root=$(cd "$(dirname "$0")/../.." && pwd)
name=jsonbro-verify-$$
trap 'docker rm -f "$name" >/dev/null 2>&1; docker volume rm -f "$name" >/dev/null 2>&1' EXIT

fail() {
    echo "::error::$*" >&2
    docker logs "$name" >&2 || true
    exit 1
}
# Start it with these arguments, at any free port of this computer.
start() {
    docker run -d --name "$name" -p 127.0.0.1::7878 --read-only --tmpfs /tmp -v "$name:/data" \
        -v "$root/examples:/files:ro" "$image" "$@" >/dev/null
    at=$(docker port "$name" 7878/tcp | head -n 1)
    url=http://localhost:${at##*:}
    for _ in $(seq 50); do
        curl -fs -o /dev/null "$url" && return
        sleep 0.2
    done
    fail "nothing answers at $url"
}
# The status of a command sent with these options of curl.
status() { curl -s -o /dev/null -w '%{http_code}' --json '{"command": "state"}' "$@"; }
expect() {
    [ "$1" = "$2" ] || fail "$3: $1 instead of $2"
    echo "OK: $3"
}
# Send a command, and look into the answer with Python.
ask() { curl -fsS --json "$1" -H 'x-jsonbro-key;' "$url/api" | python3 -c "import json, sys; print($2)" ; }
answer='json.load(sys.stdin)'

start /files/order.json
[[ "$(curl -fs "$url")" == *'<title>JSONBro'* ]] || fail "that is not the page"
echo "OK: the page is at $url"
expect "$(ask '{"command": "state"}' "${answer}['state']['document']['name']")" order.json "a file is opened"
expect "$(status -H 'x-jsonbro-key;' "$url/api")" 200 "the page may send commands"
expect "$(status "$url/api")" 403 "a command without the header is turned away"
expect "$(status -H 'x-jsonbro-key;' -H 'Origin: http://localhost:1' "$url/api")" 403 "so is another page"
expect "$(status -H 'x-jsonbro-key;' -H 'Host: evil.example' "$url/api")" 403 "and another name"
[ "$(docker inspect -f '{{.Config.User}}' "$image")" != "" ] || fail "it runs as root"

ask '{"command": "edit", "text": "{typed: 1}", "target": "document", "remember": false}' "$answer.get('error')" >/dev/null
begun=$SECONDS
docker stop "$name" >/dev/null
[ $((SECONDS - begun)) -lt 5 ] || fail "it does not end when it is asked to"
expect "$(docker inspect -f '{{.State.ExitCode}}' "$name")" 0 "it ends when it is asked to"

docker rm "$name" >/dev/null
start
names=$(ask '{"command": "history"}' "[item['names'] for item in ${answer}['data']['documents']]")
expect "$names" "[['order.json (edited)'], ['order.json']]" "a new container has the history of the old one"
