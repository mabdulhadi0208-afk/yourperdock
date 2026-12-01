// CI helper: prints the test names for one shard of `npm test` (test/run.js), so the Linux tests run on 3 machines at once.
// usage: node .github/ci/shard.js 1|2|3
// Shards 1 and 2 are fixed lists balanced by recent run times; shard 3 is every other test in test/run.js, so a new test
// always runs somewhere. A fixed name that no longer exists fails in test/run.js, which keeps these lists honest.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'test', 'run.js'), 'utf8');
const list = name => { const m = new RegExp('const ' + name + ' = \\[([^\\]]*)\\]').exec(src); if (!m) { console.error('no ' + name + ' list in test/run.js'); process.exit(2); } return m[1].match(/'[^']+'/g).map(s => s.slice(1, -1)); };
const all = [...list('NODE'), ...list('ELECTRON')];
const fixed = { 1: ['flow'], 2: ['dockfeel', 'lid', 'hide13', 'whatsnew', 'lid14', 'haptics13', 'helper11', 'apps151', 'fix153'] };
const n = process.argv[2];
const names = fixed[n] || (n === '3' ? all.filter(t => !fixed[1].includes(t) && !fixed[2].includes(t)) : null);
if (!names) { console.error('shard must be 1, 2 or 3'); process.exit(2); }
console.log(names.join(' '));
