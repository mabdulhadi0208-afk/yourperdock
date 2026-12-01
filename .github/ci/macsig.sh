#!/bin/bash
# CI helper: checks Developer ID builds. usage: macsig.sh PATH [PATH...]  (an .app, a .dmg, or a binary inside an app)
# Every path must be signed by "Developer ID Application ... (TEAM)" with a secure timestamp; apps and binaries must
# have the hardened runtime; apps and DMGs must carry a stapled notarization ticket, and Gatekeeper must accept them
# as notarized (unless assessments are turned off on this Mac, which only warns). Exits 1 on the first problem.
set -uo pipefail
TEAM=F44TV4P765
fail() { echo "::error::$1"; exit 1; }
for P in "$@"; do
  [ -e "$P" ] || fail "$P does not exist"
  info=$(codesign -dvv "$P" 2>&1) || { echo "$info"; fail "$P is not signed"; }
  echo "$info" | grep -E '^(Identifier|Authority|TeamIdentifier|Timestamp)=|flags=' | sed "s|^|  $(basename "$P"): |"
  grep -q "^Authority=Developer ID Application: .*($TEAM)$" <<< "$info" || fail "$P is not signed with Developer ID Application ($TEAM)"
  grep -q "^TeamIdentifier=$TEAM$" <<< "$info" || fail "$P has the wrong team"
  grep -q '^Timestamp=' <<< "$info" || fail "$P has no secure timestamp"
  case "$P" in
    *.dmg) codesign --verify --strict "$P" || fail "$P: signature does not verify" ;;
    *.app)
      grep -Eq 'flags=0x[0-9a-f]+\([^)]*runtime' <<< "$info" || fail "$P has no hardened runtime"
      codesign --verify --deep --strict "$P" || fail "$P: signature does not verify"
      req=$(codesign -d -r- "$P" 2>&1); echo "  designated requirement: ${req#*designated => }"
      grep -q 'anchor apple generic' <<< "$req" && grep -q "certificate leaf\[subject.OU\] = \"\{0,1\}$TEAM" <<< "$req" || fail "$P: the designated requirement is not the stable Developer ID one"
      ;;
    *)
      grep -Eq 'flags=0x[0-9a-f]+\([^)]*runtime' <<< "$info" || fail "$P has no hardened runtime"
      codesign --verify --strict "$P" || fail "$P: signature does not verify"
      ;;
  esac
  case "$P" in
    *.app|*.dmg)
      xcrun stapler validate "$P" >/dev/null 2>&1 || { xcrun stapler validate "$P"; fail "$P has no stapled notarization ticket"; }
      echo "  $(basename "$P"): notarization ticket stapled"
      if [ "${P##*.}" = dmg ]; then g=$(spctl -a -vv -t open --context context:primary-signature "$P" 2>&1); else g=$(spctl -a -vv -t exec "$P" 2>&1); fi
      echo "$g" | sed "s|^|  gatekeeper: |"
      if grep -qi 'disabled' <<< "$g"; then echo "::warning::Gatekeeper assessments are off on this Mac; the stapled ticket was checked instead"
      else grep -q 'source=Notarized Developer ID' <<< "$g" || fail "Gatekeeper does not accept $P as notarized Developer ID"; fi
      ;;
  esac
  echo "ok: $P"
done
