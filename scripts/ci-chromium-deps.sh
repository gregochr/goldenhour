#!/bin/bash
# ============================================================================
# ci-chromium-deps.sh CACHE_DIR   (run from the directory whose node_modules holds Playwright)
#
# Installs the apt packages Chromium needs, so that a slow Ubuntu mirror cannot cost the CI job
# (2026-12-23: azure.archive.ubuntu.com held one step for 17 of the job's 20 minutes).
#
# CACHE_DIR holds the .deb files between runs (.github/actions/chromium-deps caches it, keyed on the
# runner image and the Playwright version). With them there, nothing is fetched at all. Without them,
# `playwright install-deps` runs with apt told to DOWNLOAD ONLY, under a time limit, on one mirror
# after another; the install itself then runs from the files, with no time limit, so nothing ever
# kills dpkg half way. The package list is Playwright's own on both routes.
#
# Environment (the defaults are the runner's; the tests override them):
#   CHROMIUM_DEPS_TIMEOUT    seconds allowed for each mirror, default 150
#   CHROMIUM_DEPS_MIRRORS    fallback mirrors, tried in order after the runner's own
#   CHROMIUM_DEPS_SUDO       default "sudo"
#   CHROMIUM_DEPS_APT_CONF   apt configuration directory, default /etc/apt/apt.conf.d
#   CHROMIUM_DEPS_MIRRORLIST the runner's mirror list, default /etc/apt/apt-mirrors.txt
#   CHROMIUM_DEPS_SOURCES    apt sources rewritten when there is no mirror list
# ============================================================================

set -uo pipefail

if [[ "$#" -ne 1 ]]; then
    echo "usage: ci-chromium-deps.sh CACHE_DIR" >&2
    exit 2
fi

CACHE_DIR="$1"
LIMIT="${CHROMIUM_DEPS_TIMEOUT:-150}"
MIRRORS="${CHROMIUM_DEPS_MIRRORS:-http://archive.ubuntu.com/ubuntu/ https://mirrors.edge.kernel.org/ubuntu/}"
SUDO="${CHROMIUM_DEPS_SUDO-sudo}"
APT_CONF_DIR="${CHROMIUM_DEPS_APT_CONF:-/etc/apt/apt.conf.d}"
MIRRORLIST="${CHROMIUM_DEPS_MIRRORLIST:-/etc/apt/apt-mirrors.txt}"
SOURCES="${CHROMIUM_DEPS_SOURCES:-/etc/apt/sources.list.d/ubuntu.sources}"
# The marker says every .deb of a finished download is beside it (there may be none to fetch).
MARKER="${CACHE_DIR}/.complete"
CONF="${APT_CONF_DIR}/99zz-ci-chromium-deps"

STAGING="$(mktemp -d)"
# apt downloads as its own user, and wants a partial/ directory.
mkdir -p "${STAGING}/partial"
chmod 755 "$STAGING"

# shellcheck disable=SC2329  # run by the EXIT trap
cleanup() {
    $SUDO rm -f "$CONF"
    $SUDO rm -rf "$STAGING"
}
trap cleanup EXIT

install_debs() {
    local debs=("$1"/*.deb)
    if [[ ! -e "${debs[0]}" ]]; then
        echo "Nothing to install: the runner image already has every package."
        return 0
    fi
    # dpkg, not apt-get: with a package index that lists the same versions, apt-get wants to fetch them again
    # even from local files. The two calls are the ones apt itself makes (apt-get -o Debug::pkgDPkgPM=1):
    # an upgrade of packages that depend on each other needs --auto-deconfigure ("libasound2-data breaks
    # libasound2t64"), and a missing dependency is still a failure, at the second call.
    local dpkg=(env DEBIAN_FRONTEND=noninteractive dpkg --force-confdef --force-confold)
    if [[ -n "$SUDO" ]]; then
        dpkg=("$SUDO" "${dpkg[@]}")
    fi
    "${dpkg[@]}" --auto-deconfigure --unpack "${debs[@]}" && "${dpkg[@]}" --configure --pending
}

use_mirror() {
    echo "::warning::Trying the next apt mirror: $1"
    if [[ -f "$MIRRORLIST" ]]; then
        printf '%s\n' "$1" | $SUDO tee "$MIRRORLIST" > /dev/null
    else
        $SUDO sed -i -E "s|^URIs: .*|URIs: $1|" "$SOURCES"
    fi
}

# Runs one apt command that downloads only, into the staging directory. Run as root, so `timeout` can end
# apt itself: an unprivileged one could not signal the processes it starts through its own sudo.
fetch() {
    printf '%s\n' \
        "Dir::Cache::Archives \"${STAGING}\";" \
        'APT::Get::Download-Only "true";' \
        'APT::Keep-Downloaded-Packages "true";' \
        'Acquire::http::Timeout "20";' \
        'Acquire::https::Timeout "20";' \
        | $SUDO tee "$CONF" > /dev/null
    $SUDO timeout --kill-after=10 "$LIMIT" env "PATH=${PATH}" DEBIAN_FRONTEND=noninteractive "$@"
    local rc=$?
    $SUDO rm -f "$CONF"
    return "$rc"
}

# A cache that half installed leaves packages unconfigured, and apt then refuses every install that names
# packages, Playwright's included. A bare `apt-get -f install` is what it accepts.
repair() {
    if $SUDO apt-get check > /dev/null 2>&1; then
        return 0
    fi
    echo "::warning::Packages are half installed; repairing them first."
    fetch sh -c 'apt-get update && apt-get -f install -y --no-install-recommends' && install_debs "$STAGING"
}

if [[ -f "$MARKER" ]]; then
    echo "Installing Chromium's packages from the cache; nothing is fetched."
    if install_debs "$CACHE_DIR"; then
        exit 0
    fi
    echo "::warning::The cached packages did not install; downloading them afresh."
    rm -f "$MARKER" "${CACHE_DIR}"/*.deb
fi

mkdir -p "$CACHE_DIR"
# The first round uses the runner's own mirror, so its entry is empty.
for mirror in "" $MIRRORS; do
    if [[ -n "$mirror" ]]; then
        use_mirror "$mirror"
    fi
    if repair && fetch npx playwright install-deps chromium; then
        for deb in "${STAGING}"/*.deb; do
            if [[ -e "$deb" ]]; then
                cp "$deb" "$CACHE_DIR/" || exit 1
            fi
        done
        install_debs "$CACHE_DIR" || { echo "::error::Chromium's packages downloaded but did not install."; exit 1; }
        touch "$MARKER"
        exit 0
    fi
    echo "::warning::Downloading Chromium's packages failed or took over ${LIMIT}s."
done

echo "::error::Chromium's system packages could not be downloaded from any apt mirror."
exit 1
