#!/usr/bin/env bash
# minimaDocs for Mac's OWN update feed, the one main/updater.cjs reads:
#   https://eurobuddha.com/pandaapps/minimadocs-desktop.json
# Same shape as minimaCore Desktop's feed; copied from Pandamonium's scripts/publish-pandamonium-feed.sh.
# The store publishes one desktop platform for minimaDocs, mac-arm64, so that is the one row.
# Run it AFTER `gh release create mac-v<ver>` with the signed DMG attached: the DMG is downloaded from
# that release and hashed here, so the row is only written for bytes that are really there. If the
# asset is missing the feed is not touched (exit 1).
# Usage: scripts/publish-update-feed.sh <ver> "<release notes>"
set -euo pipefail
VER="${1:?version, e.g. 0.1.5}"; NOTES="${2:-minimaDocs for Mac $VER}"
HOST="${STORE_HOST:-root@eurobuddha.com}"
REMOTE_DIR="/var/www/html/pandaapps"
URL_LIVE="https://eurobuddha.com/pandaapps/minimadocs-desktop.json"
NAME="minimaDocs-$VER-mac-arm64.dmg"
URL="https://github.com/eurobuddha/minimaDocs/releases/download/mac-v$VER/$NAME"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/$NAME" "$URL" || { echo "$NAME is not on release mac-v$VER - refusing to write the feed"; exit 1; }
SHA="$(shasum -a 256 "$TMP/$NAME" | cut -d' ' -f1)"; SIZE="$(wc -c < "$TMP/$NAME" | tr -d ' ')"
echo "mac-arm64: $NAME sha256 $SHA ($SIZE bytes)"
python3 -c '
import json, sys, datetime
ver, notes, url, sha, size, out = sys.argv[1:7]
json.dump({"app": "minimaDocs Desktop", "version": ver, "date": datetime.date.today().isoformat(), "notes": notes,
           "platforms": {"mac-arm64": {"file": url, "sha256": sha, "size": int(size)}}}, open(out, "w"), indent=2)
' "$VER" "$NOTES" "$URL" "$SHA" "$SIZE" "$TMP/minimadocs-desktop.json"
ssh "$HOST" "mkdir -p $REMOTE_DIR"
scp -q "$TMP/minimadocs-desktop.json" "$HOST:$REMOTE_DIR/minimadocs-desktop.json"
curl -fsSL "$URL_LIVE" | python3 -c "
import sys, json
d = json.load(sys.stdin); p = d.get('platforms', {}).get('mac-arm64', {})
print('live feed:', d.get('version'), sorted(d.get('platforms', {})))
if d.get('version') != '$VER' or p.get('file') != '$URL' or p.get('sha256') != '$SHA' or p.get('size') != $SIZE:
    print('LIVE FEED DOES NOT MATCH'); sys.exit(1)
print('mac-arm64 row live: $URL sha256 $SHA')"
