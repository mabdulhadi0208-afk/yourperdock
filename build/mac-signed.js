'use strict';
// The Developer ID build: package.json's "build", signed with the hardened runtime and a secure timestamp, then
// notarized by Apple and stapled. CI uses it only when the CSC_LINK secret is set (.github/workflows/build.yml):
//   npx electron-builder --config build/mac-signed.js --mac dir --arm64 --publish never
// with CSC_KEYCHAIN and CSC_NAME from .github/ci/keychain.sh, and APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and
// APPLE_TEAM_ID for notarization (@electron/notarize: notarytool submit --wait, then stapler staple).
// The helper (native/bin/ypd-dock -> Contents/MacOS/ypd-dock) and the window add-on (ypd-dockwin.node) are signed by
// CI before packaging, inside-out, with their own identifiers and build/entitlements.helper.plist (no exceptions), so
// electron-builder leaves them as they are (signIgnore) and seals them into the app.
// package.json keeps "identity": null, so a plain local build stays unsigned and CI without the secret stays ad-hoc.
const base = require('../package.json').build;
const { identity, ...mac } = base.mac; // eslint-disable-line no-unused-vars
module.exports = {
  ...base,
  mac: {
    ...mac,
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.inherit.plist',
    signIgnore: ['/Contents/MacOS/ypd-dock$', '/ypd-dockwin\\.node$'],
    notarize: true,
  },
};
