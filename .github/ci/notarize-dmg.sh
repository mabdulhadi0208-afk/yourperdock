#!/bin/bash
# CI helper: sign a DMG with the Developer ID identity from keychain.sh (CSC_NAME, CSC_KEYCHAIN), send it to Apple's
# notary (APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID), wait for the answer, staple the ticket and check it.
# usage: notarize-dmg.sh FILE.dmg   Exits non-zero (and prints Apple's log) when the notary does not accept it.
set -euo pipefail
DMG=$1
: "${CSC_NAME:?run keychain.sh setup first}" "${CSC_KEYCHAIN:?run keychain.sh setup first}"
: "${APPLE_ID:?}" "${APPLE_APP_SPECIFIC_PASSWORD:?}" "${APPLE_TEAM_ID:?}"
codesign --force --sign "$CSC_NAME" --keychain "$CSC_KEYCHAIN" --timestamp "$DMG"
AUTH=(--apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" --team-id "$APPLE_TEAM_ID")
OUT=$(mktemp)
ok=0
for attempt in 1 2; do
  # notarytool's own wait limit stays under the step's timeout-minutes, so a slow notary fails here with a message
  set +e
  xcrun notarytool submit "$DMG" "${AUTH[@]}" --wait --timeout 140m --output-format json > "$OUT"
  rc=$?
  set -e
  STATUS=$(node -e "try { console.log(JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')).status || '') } catch { console.log('') }" "$OUT")
  ID=$(node -e "try { console.log(JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')).id || '') } catch { console.log('') }" "$OUT")
  echo "notary: attempt $attempt, exit $rc, status '${STATUS}', submission ${ID:-none}"
  if [ "$STATUS" = Accepted ]; then ok=1; break; fi
  if [ -n "$ID" ]; then xcrun notarytool log "$ID" "${AUTH[@]}" || true; fi
  # Invalid or Rejected is Apple's answer about the file: trying again changes nothing. No answer at all may be the network.
  case "$STATUS" in Invalid|Rejected) break ;; esac
  sleep 20
done
rm -f "$OUT"
[ "$ok" = 1 ] || { echo "::error::Apple's notary did not accept $DMG (status '${STATUS}')"; exit 1; }
for i in 1 2 3; do xcrun stapler staple "$DMG" && break; echo "staple attempt $i failed, the ticket may not be published yet"; sleep 15; done
bash "$(dirname "$0")/macsig.sh" "$DMG"
