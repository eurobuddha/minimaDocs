#!/usr/bin/env bash
# verify-mac.sh — verify distribution signing for supported Macs: Developer ID signature that passes a
# strict deep verify, hardened runtime, Gatekeeper's own assessment, notarization tickets stapled to the app
# AND to the DMG (so it verifies offline). Exits non-zero on the first failure.
# Run after `npm run dist:mac` + scripts/notarize-dmg.sh (what `npm run dist:mac:signed` does), or in CI.
# NOTE: codesign output is captured into variables first — `codesign | grep -q` under pipefail fails on a
# PASSING check (grep closes the pipe early, codesign dies with SIGPIPE).
# verify-mac.sh <dmg> checks that DMG instead (e.g. one downloaded from a release): the app checks run on
# the minimaDocs.app inside it, mounted read-only. scripts/publish-update-feed.sh uses this form.
set -euo pipefail
if [ $# -ge 1 ]; then
  [ -f "$1" ] || { echo "no such dmg: $1"; exit 1; }
  DMG="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
  MNT="$(mktemp -d)"
  hdiutil attach "$DMG" -mountpoint "$MNT" -readonly -nobrowse -quiet || { echo "FAIL: cannot mount $DMG"; exit 1; }
  trap 'hdiutil detach "$MNT" -quiet 2>/dev/null || hdiutil detach "$MNT" -force -quiet 2>/dev/null || true; rmdir "$MNT" 2>/dev/null || true' EXIT
  APP="$MNT/minimaDocs.app"
  [ -d "$APP" ] || { echo "FAIL: no minimaDocs.app inside $DMG"; exit 1; }
else
  cd "$(dirname "$0")/.."
  APP=$(ls -d dist/mac*/*.app 2>/dev/null | head -1)
  DMG=$(ls dist/*.dmg 2>/dev/null | sort -V | tail -1)
  [ -n "$APP" ] || { echo "no .app under dist/ — build first"; exit 1; }
  [ -n "$DMG" ] || { echo "no .dmg under dist/ — build first"; exit 1; }
fi

echo "== app: $APP"
INFO=$(codesign -dv --verbose=2 "$APP" 2>&1 || true)
echo "$INFO" | grep -E 'Authority=Developer ID Application|TeamIdentifier|Timestamp|flags=' || true
echo "$INFO" | grep -q 'Authority=Developer ID Application' || { echo "FAIL: not signed with a Developer ID Application certificate"; exit 1; }
echo "$INFO" | grep -q 'flags=.*runtime' || { echo "FAIL: hardened runtime not enabled"; exit 1; }
codesign --verify --deep --strict --verbose=1 "$APP" && echo "ok: codesign strict deep verify"
xcrun stapler validate "$APP" > /dev/null && echo "ok: notarization ticket stapled to the app"
ASSESS=$(spctl --assess --type execute --verbose=2 "$APP" 2>&1 || true)
echo "$ASSESS" | grep -q 'accepted' || { echo "FAIL: Gatekeeper rejects the app: $ASSESS"; exit 1; }
echo "$ASSESS" | grep -q 'Notarized Developer ID' || { echo "FAIL: Gatekeeper does not see a notarized Developer ID app: $ASSESS"; exit 1; }
echo "ok: spctl accepts the app (Notarized Developer ID)"

echo "== dmg: $DMG"
DINFO=$(codesign -dv --verbose=2 "$DMG" 2>&1 || true)
echo "$DINFO" | grep -q 'Authority=Developer ID Application' || { echo "FAIL: dmg container not signed with Developer ID Application"; exit 1; }
codesign --verify --strict "$DMG" && echo "ok: dmg container signature verified"
xcrun stapler validate "$DMG" > /dev/null && echo "ok: notarization ticket stapled to the dmg" \
  || { echo "FAIL: no ticket stapled to the dmg — run scripts/notarize-dmg.sh"; exit 1; }
DASSESS=$(spctl --assess --type open --context context:primary-signature --verbose=2 "$DMG" 2>&1 || true)
echo "$DASSESS" | grep -q 'accepted' || { echo "FAIL: Gatekeeper rejects the dmg: $DASSESS"; exit 1; }
echo "ok: spctl accepts the dmg"

echo "ALL OK — $DMG passes signing and Gatekeeper checks (Apple Silicon, macOS 13+)"
