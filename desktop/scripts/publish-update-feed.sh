#!/usr/bin/env bash
# minimaDocs for Mac's OWN update feed, the one main/updater.cjs reads:
#   https://eurobuddha.com/pandaapps/minimadocs-desktop.json
# Same shape as minimaCore Desktop's feed; mirrors Pandamonium's scripts/publish-pandamonium-feed.sh.
# The store publishes one desktop platform for minimaDocs, mac-arm64, so that is the one row.
# Run it AFTER `gh release create mac-v<ver>` with the signed DMG attached. The DMG is downloaded from that
# release and must pass scripts/verify-mac.sh (Developer ID signed, notarized and stapled, accepted by
# Gatekeeper, app inside checked read-only) before it is hashed; the row is only written for those bytes.
# Anything missing or failing: exit 1 and the feed is not touched. The upload is atomic (.tmp, then mv).
# Usage: scripts/publish-update-feed.sh <ver> "<release notes>"
set -euo pipefail
VER="${1:?version, e.g. 0.1.6}"; NOTES="${2:-minimaDocs for Mac $VER}"
[[ "$VER" =~ ^[0-9]+(\.[0-9]+){1,3}(-[0-9A-Za-z.]+)?$ ]] || { echo "bad version: $VER"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
HOST="${STORE_HOST:-root@eurobuddha.com}"
REMOTE_DIR="/var/www/html/pandaapps"
URL_LIVE="https://eurobuddha.com/pandaapps/minimadocs-desktop.json"
NAME="minimaDocs-$VER-mac-arm64.dmg"
URL="https://github.com/eurobuddha/minimaDocs/releases/download/mac-v$VER/$NAME"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/$NAME" "$URL" || { echo "$NAME is not on release mac-v$VER - refusing to write the feed"; exit 1; }
# house rule: a release DMG is signed, notarized, stapled and accepted by Gatekeeper, or it is not offered
bash "$HERE/verify-mac.sh" "$TMP/$NAME" || { echo "$NAME fails the Mac signing checks - refusing to write the feed"; exit 1; }
SHA="$(shasum -a 256 "$TMP/$NAME" | cut -d' ' -f1)"; SIZE="$(wc -c < "$TMP/$NAME" | tr -d ' ')"
echo "mac-arm64: $NAME sha256 $SHA ($SIZE bytes)"
FEED="$TMP/minimadocs-desktop.json"
python3 -c '
import json, sys, datetime
ver, notes, url, sha, size, out = sys.argv[1:7]
json.dump({"app": "minimaDocs Desktop", "version": ver, "date": datetime.date.today().isoformat(), "notes": notes,
           "platforms": {"mac-arm64": {"file": url, "sha256": sha, "size": int(size)}}}, open(out, "w"), indent=2)
' "$VER" "$NOTES" "$URL" "$SHA" "$SIZE" "$FEED"
ssh "$HOST" "mkdir -p $REMOTE_DIR"
scp -q "$FEED" "$HOST:$REMOTE_DIR/minimadocs-desktop.json.tmp"
ssh "$HOST" "mv -f $REMOTE_DIR/minimadocs-desktop.json.tmp $REMOTE_DIR/minimadocs-desktop.json"   # atomic: no client reads a half-written feed
curl -fsSL "$URL_LIVE" | python3 -c "
import sys, json
live = json.load(sys.stdin); local = json.load(open('$FEED'))
print('live feed:', live.get('version'), sorted(live.get('platforms', {})))
if live != local: print('LIVE FEED DIFFERS FROM WHAT WAS WRITTEN (version, file, sha256 or size)'); sys.exit(1)
print('mac-arm64 row live: $URL sha256 $SHA')"
