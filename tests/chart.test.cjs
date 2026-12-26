const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const context = {};
vm.runInNewContext(fs.readFileSync(__dirname + "/../frontend/chart.js", "utf8"), context);
const rows = [10, -40, 25, -5, 7, 3].map(difference => ({difference}));
const full = context.candles(rows, 0, 2);
assert.equal(full.length, 2);
assert.equal(full[0].low, -30);
assert.equal(full[0].high, 10);
assert.equal(full[0].close, -5);
assert.equal(full[1].mean, -2.5);
for (const limit of [0, 1, 3, 50]) {
  const bars = context.candles(rows, limit, 10);
  assert.equal(bars.at(-1).close, 0);
  assert.equal(bars.at(-1).end, rows.length);
}
assert.equal(context.candles(rows, 3, 10)[0].open, -5);
assert.equal(context.candles([{difference:0}], 0, 20)[0].close, 0);
