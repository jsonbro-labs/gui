#!/usr/bin/env bash
# The steps of .github/workflows/release.yml around the builds.
#
#   scripts/release.sh check         the versions agree, and for a tag it names that version
#                                    and CI passed on its commit; sets the output "version"
#   scripts/release.sh publish DIST  the GitHub release of the tag, with the files in DIST
#                                    and SHA256SUMS
#
# Runs in GitHub Actions: needs GITHUB_*, and GH_TOKEN for gh. "check" also runs elsewhere.
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
    echo "::error::$*" >&2
    exit 1
}
tag=
[ "${GITHUB_REF_TYPE:-}" != tag ] || tag=$GITHUB_REF_NAME
version=$(sed -n 's/^version = "\(.*\)"$/\1/p' Cargo.toml | head -n 1)

# Wait until CI passed on this commit. Once is enough: it runs again for each branch the
# commit is pushed to.
ci_passed() {
    local runs passed
    for _ in $(seq 120); do
        runs=$(gh run list --workflow ci.yml --commit "$GITHUB_SHA" --event push \
            --json status,conclusion,url --jq '.[] | "\(.status) \(.conclusion) \(.url)"')
        passed=$(grep -m 1 '^completed success ' <<<"$runs" || true)
        if [ -n "$passed" ]; then
            echo "CI passed: ${passed##* }"
            return
        fi
        if [ -n "$runs" ] && ! grep -qv '^completed' <<<"$runs"; then
            fail "CI did not pass on this commit: $runs"
        fi
        echo "waiting for CI: ${runs:-no run for $GITHUB_SHA yet}"
        sleep 15
    done
    fail "no finished CI run for $GITHUB_SHA: tag a commit that was pushed to develop"
}

case ${1:-} in
check)
    grep -qF "\"version\": \"$version\"," package.json || fail "package.json has another version than Cargo.toml, $version"
    [[ "$(grep -A1 '^name = "jsonbro-gui"$' Cargo.lock)" == *"version = \"$version\""* ]] || fail "Cargo.lock does not have version $version"
    [ -z "$tag" ] || [ "$tag" = "v$version" ] || fail "the tag $tag does not name version $version"
    echo "version $version"
    [ -z "${GITHUB_OUTPUT:-}" ] || echo "version=$version" >>"$GITHUB_OUTPUT"
    [ -z "$tag" ] || ci_passed
    ;;
publish)
    dist=${2:?usage: $0 publish <dist>}
    [ -n "$tag" ] || fail "publish needs a tag"
    sums=$(cd "$dist" && sha256sum -- *)
    echo "$sums" | tee "$dist/SHA256SUMS"

    flags=(--latest)
    [[ "$version" != *-* ]] || flags=(--prerelease --latest=false)
    previous=$(git tag --list 'v*' --sort=-v:refname | grep -vxF "$tag" | head -n 1 || true)
    [ -z "$previous" ] || flags+=(--generate-notes --notes-start-tag "$previous")
    notes=$(sed "s|@VERSION@|$version|g" packaging/release-notes.md)
    gh release create "$tag" "$dist"/* --verify-tag --title "JSONBro for the desktop $version" \
        --notes "$notes" "${flags[@]}"
    ;;
*) fail "usage: $0 check|publish [dist]" ;;
esac
