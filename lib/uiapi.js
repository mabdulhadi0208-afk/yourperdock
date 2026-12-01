// The interface API: what a live interface bundle (lib/liveui.js) may rely on in this app's preload and main process.
// Bump UI_API whenever the preload's channels or methods change, or what the main process answers on them changes in a
// way the pages rely on; a live bundle built after the bump then only goes to apps that have it (its minShell).
// PRELOAD_SHA256 is the preload this UI_API was set for: test/unit.js fails when preload.js changes without updating
// both (bump UI_API, then: sha256sum preload.js).
module.exports = {
  UI_API: 1,
  PRELOAD_SHA256: 'f6e0c045824268d1619672fcfaac15bb39e5270b6131a3347d7d0d55b75bae2f',
  // what a live bundle carries (all of it interface: html, css, renderer js, fonts, images), and what it must hold
  LIVE_PATHS: ['ui', 'fonts', 'build/icon.png'],
  REQUIRED: ['ui/dock.html', 'ui/dock.js', 'ui/settings.html', 'ui/settings.js', 'ui/maison.css'],
  REPO: 'mabdulhadi0208-afk/yourperdock',
};
