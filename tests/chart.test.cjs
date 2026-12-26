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

// Chart coordinates must stay finite on narrow screens and after rotation.
const plot = {setAttribute() {}, getBoundingClientRect:()=>({left:0})};
const controls = {plot, range:{value:"0"}, readout:{}, cursor:{setAttribute(k,x){
  assert(Number.isFinite(x) && x>=0 && x<=plot.clientWidth);
}}};
context.document = {getElementById: id=>controls[id]};
for (const width of [140, 198, 262, 320, 390, 480, 768, 1024, 1366, 1920]) {
  plot.clientWidth=width;
  const batch=Array.from({length:500},(_,i)=>({difference:i%2 ? 2800 : -2900}));
  context.drawBatch(batch,String);
  assert(!/NaN|Infinity/.test(plot.innerHTML));
  plot.onpointerdown({clientX:0});
  assert.match(controls.readout.textContent,/^Record 1/);
  plot.onpointermove({clientX:width});
  assert.match(controls.readout.textContent,/500  ·  Balance -25000/);
}
