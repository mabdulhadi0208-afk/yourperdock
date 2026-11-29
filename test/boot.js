// Test boot: runs the real YourperDock main process (../main.js) under a throwaway profile (YPD_TEST_DIR, or a new
// temp folder), so tests can drive its windows. Off macOS it still starts (Linux under xvfb-run); the Mac-only parts stay quiet.
const fs = require('fs'), path = require('path'), os = require('os');
const { app } = require('electron');
process.env.YPD_TEST = '1';
process.env.YPD_UPDATE_BASE = process.env.YPD_UPDATE_BASE || 'http://127.0.0.1:9';   // never the real GitHub from a test
const DIR = process.env.YPD_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'ypd-test-'));
fs.mkdirSync(DIR, { recursive: true });
if (process.env.YPD_TEST_SETTINGS) fs.writeFileSync(path.join(DIR, 'settings.json'), process.env.YPD_TEST_SETTINGS);
app.setPath('userData', DIR); app.setPath('logs', path.join(DIR, 'logs'));
try { app.setVersion(require('../package.json').version); } catch {}
const main = require('../main.js');
module.exports = { app, DIR, main: main._test };
