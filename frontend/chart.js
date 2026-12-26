// Each candle covers a contiguous group in input order. Zoom keeps the
// opening balance from earlier payments so the last close always reconciles.
function candles(rows, limit, maxBars) {
  const start = Math.max(0, rows.length - (limit || rows.length));
  const step = Math.ceil((rows.length - start) / maxBars);
  let balance = rows.slice(0, start).reduce((sum, r) => sum + r.difference, 0);
  const bars = [];
  for (let i = start; i < rows.length; i += step) {
    const end = Math.min(i + step, rows.length);
    const bar = {first:i+1, end, open:balance, high:balance, low:balance};
    for (let j = i; j < end; j++) {
      balance += rows[j].difference;
      bar.low = Math.min(bar.low, balance);
      bar.high = Math.max(bar.high, balance);
    }
    bar.close = balance;
    bars.push(bar);
    const recent = bars.slice(-5);
    bar.mean = recent.reduce((sum, b) => sum + b.close, 0) / recent.length;
  }
  return bars;
}

function drawBatch(rows, money) {
  const plot = document.getElementById("plot");
  const range = document.getElementById("range");
  const width = Math.max(plot.clientWidth || 720, 140);
  const bars = candles(rows, Number(range.value), Math.max(1,Math.floor((width-96)/9)));
  const top = Math.max(...bars.map(b => b.high));
  const bottom = Math.min(...bars.map(b => b.low));
  const pad = Math.max(1, (top-bottom)*.08);
  const y = n => 12 + 230*(top+pad-n)/(top-bottom+2*pad);
  const stride = (width-96)/bars.length;
  const x = i => 76+(i+.5)*stride;
  const compact = new Intl.NumberFormat("en-IN", {notation:"compact",maximumFractionDigits:2});
  let svg = '';
  for (let i=0; i<=4; i++) {
    const value = top+pad-(top-bottom+2*pad)*i/4;
    const amount = Math.round(value)/100;
    svg += '<path d="M68 '+y(value)+' H'+width+'"/><text x="0" y="'+(y(value)+4)+'">₹'+compact.format(amount)+'</text>';
  }
  const interval = Math.max(1, Math.ceil(bars.length / Math.max(1, Math.floor((width-96)/70))));
  bars.forEach((b,i) => {
    if (i%interval===0) {
      svg += '<path d="M'+x(i)+' 12 V242"/><text text-anchor="middle" x="'+x(i)+'" y="264">#'+b.first+'</text>';
    }
    const color = b.close>=b.open ? "#ecfff9" : "#54867d";
    const thick = Math.min(10,stride*.63);
    svg += '<g fill="'+color+'"><path stroke="'+color+'" d="M'+x(i)+' '+y(b.high)+' V'+y(b.low)+'"/>'+
      '<rect x="'+(x(i)-thick/2)+'" y="'+Math.min(y(b.open),y(b.close))+'" width="'+thick+'" height="'+Math.max(2,Math.abs(y(b.open)-y(b.close)))+'"/></g>';
  });
  const points = bars.map((b,i)=>x(i)+','+y(b.mean)).join(' ');
  plot.innerHTML = '<svg aria-hidden="true" viewBox="0 0 '+width+' 276" width="100%" height="276">'+svg+
    '<polyline points="'+points+'" fill="none" stroke="#4ffad6" stroke-width="1.8"/><line id="cursor" y1="12" y2="242" stroke="#c6fff599" stroke-dasharray="3 4"/></svg>';
  const show = i => {
    const b = bars[i];
    const cursor = document.getElementById("cursor");
    cursor.setAttribute("x1",x(i));
    cursor.setAttribute("x2",x(i));
    const text = 'Record '+b.first+(b.end===b.first?'':'–'+b.end)+'  ·  Balance '+money(b.close)+'  ·  Change '+money(b.close-b.open);
    document.getElementById("readout").textContent = text;
    plot.setAttribute("aria-valuenow",i+1);
    plot.setAttribute("aria-valuetext",text);
  };
  plot.tabIndex = 0;
  plot.setAttribute("role","slider");
  plot.setAttribute("aria-label","Cumulative difference by payment group");
  plot.setAttribute("aria-valuemin",1);
  plot.setAttribute("aria-valuemax",bars.length);
  let index = bars.length-1;
  show(index);
  plot.onpointermove = plot.onpointerdown = e => {
    index = Math.max(0, Math.min(bars.length-1, Math.floor((e.clientX-plot.getBoundingClientRect().left-76)/stride)));
    show(index);
  };
  plot.onkeydown = e => {
    const move = {ArrowLeft:index-1, ArrowRight:index+1, Home:0, End:bars.length-1};
    if (!Object.hasOwn(move,e.key)) return;
    e.preventDefault();
    index = Math.max(0,Math.min(bars.length-1,move[e.key]));
    show(index);
  };
}
