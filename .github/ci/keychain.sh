#!/bin/bash
# CI helper: the Developer ID signing keychain for the mac job.
#   keychain.sh setup     with CSC_LINK (base64 .p12) and CSC_KEY_PASSWORD in the environment: imports the certificate
#                         into a temporary keychain, checks it holds "Developer ID Application ... (TEAM)", and writes
#                         MAC_SIGNED=1, CSC_KEYCHAIN and CSC_NAME (the identity's SHA-1, which electron-builder and
#                         codesign both take) to $GITHUB_ENV. Without CSC_LINK it writes MAC_SIGNED=0 (the ad-hoc path).
#   keychain.sh cleanup   deletes the temporary keychain and puts the user's keychain search list back as it was
#                         (this matters on the owner's own Mac when the job runs self-hosted).
# Never prints the certificate, its password or the keychain password.
set -euo pipefail
TEAM=F44TV4P765
TMP="${RUNNER_TEMP:-${TMPDIR:-/tmp}}"
KC="$TMP/ci-signing.keychain-db"
LIST="$TMP/ci-keychains.orig"
OUT="${GITHUB_ENV:-/dev/stdout}"
case "${1:-}" in
  setup)
    if [ -z "${CSC_LINK:-}" ]; then
      echo "no CSC_LINK secret: ad-hoc signing, no notarization"
      echo "MAC_SIGNED=0" >> "$OUT"
      exit 0
    fi
    P12="$TMP/ci-signing.p12"
    PASS=$(openssl rand -hex 24)
    echo "::add-mask::$PASS"
    node -e "require('fs').writeFileSync(process.argv[1], Buffer.from(process.env.CSC_LINK.replace(/\s+/g, ''), 'base64'), { mode: 0o600 })" "$P12"
    security delete-keychain "$KC" 2>/dev/null || true
    security create-keychain -p "$PASS" "$KC"
    security set-keychain-settings -lut 21600 "$KC"
    security unlock-keychain -p "$PASS" "$KC"
    security import "$P12" -k "$KC" -f pkcs12 -P "${CSC_KEY_PASSWORD:-}" -T /usr/bin/codesign -T /usr/bin/security >/dev/null
    rm -f "$P12"
    security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$PASS" "$KC" >/dev/null
    # codesign looks the identity up through the search list: put ours first, keep the rest, remember the old list
    [ -f "$LIST" ] || security list-keychains -d user > "$LIST"
    # shellcheck disable=SC2046
    eval "security list-keychains -d user -s \"$KC\" $(tr '\n' ' ' < "$LIST")"
    ID=$(security find-identity -v -p codesigning "$KC" | grep "Developer ID Application" | grep "($TEAM)" | head -1 | awk '{print $2}' || true)
    if [ -z "$ID" ]; then
      echo "::error::CSC_LINK holds no valid \"Developer ID Application ... ($TEAM)\" identity"
      security find-identity -v -p codesigning "$KC" | sed -E 's/[0-9A-F]{40}/<hash>/'
      exit 1
    fi
    echo "signing with Developer ID Application, team $TEAM"
    { echo "MAC_SIGNED=1"; echo "CSC_KEYCHAIN=$KC"; echo "CSC_NAME=$ID"; } >> "$OUT"
    ;;
  cleanup)
    if [ -f "$LIST" ]; then
      eval "security list-keychains -d user -s $(tr '\n' ' ' < "$LIST")" || true
      rm -f "$LIST"
    fi
    security delete-keychain "$KC" 2>/dev/null || true
    rm -f "$TMP/ci-signing.p12"
    echo "signing keychain removed"
    ;;
  *) echo "usage: keychain.sh setup|cleanup" >&2; exit 2 ;;
esac
