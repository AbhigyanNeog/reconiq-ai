// Charts use integer counts or amounts in paise. Labels come from the app.
function ring(parts, center, caption) {
  const total = parts.reduce((sum, part) => sum + part[1], 0);
  let offset = 0;
  const bands = parts.map(([,count,color]) => {
    const start = offset;
    offset += count / (total || 1) * 100;
    return color+" "+start+"% "+offset+"%";
  });
  return '<div class="wheel" style="background:'+
    (total ? 'conic-gradient('+bands.join(',')+')' : '#42675e')+
    '"><div><strong>'+center+'</strong>'+caption+'</div></div>';
}

function breakdown(title, parts, center, caption) {
  return '<div class="visual">'+ring(parts,center,caption)+'<div><h3>'+title+'</h3>'+
    parts.map(([name,n,color])=>'<div class="key"><i style="background:'+color+'"></i>'+name+'<b>'+n+'</b></div>').join('')+
    '</div></div>';
}

function comparison(title, pairs, format) {
  const scale = Math.max(1,...pairs.map(pair=>pair[1]));
  return '<div class="visual compare"><h3>'+title+'</h3>'+pairs.map(([name,n])=>
    '<div class="key">'+name+'<b>'+format(n)+'</b></div><div class="track"><i style="width:'+100*n/scale+'%"></i></div>'
  ).join('')+'</div>';
}

function transactionStats(rows,money) {
  let matched=0, expected=0, actual=0, extra=0, short=0;
  for(const row of rows) {
    matched += Number(row.status==="matched");
    expected += row.expected;
    actual += row.actual;
    extra += Math.max(0,row.difference);
    short += Math.max(0,-row.difference);
  }
  return breakdown("Filtered payments",[["Matched",matched,"#66e7bb"],["Exceptions",rows.length-matched,"#ffc486"]],rows.length,"payments")+
    comparison("Settlement totals",[["Expected",expected],["Bank credits",actual]],money)+
    comparison("Differences by direction",[["Excess credits",extra],["Shortfalls",short]],money);
}

function reviewStats(events,total) {
  const latest=new Map();
  for(const e of events) if(e.event==="human_review") latest.set(e.detail.payment_id,e.detail.decision);
  const escalated=[...latest.values()].filter(v=>v==="escalate").length;
  const count=latest.size;
  return breakdown("Latest decision per exception",[
    ["Reviewed",count-escalated,"#66e7bb"],["Escalated",escalated,"#ffad87"],["Pending",total-count,"#527973"]
  ],total ? Math.round(100*count/total)+"%" : "—","assessed")+
    '<div class="visual compare"><h3>Review queue</h3><strong>'+ (total-count)+' remaining</strong><p>Decisions are logged separately. Original settlement amounts and flags stay unchanged.</p><button id="queue">Inspect exceptions →</button></div>';
}

function evaluationStats(m) {
  const scores=[["Link precision",m.link_precision],["Link recall",m.link_recall],["Link F1",m.link_f1],
    ["Status accuracy",m.status_accuracy],["Exact payment links",m.exact_payment_link_accuracy]];
  return '<div class="insights">'+scores.map(([title,value])=>
    '<div class="score">'+ring([["score",value,"#64e8bd"],["gap",1-value,"#36605a"]],(100*value).toFixed(2)+"%","")+
    '<h3>'+title+'</h3></div>').join("")+'</div>'+
    '<div class="insights">'+comparison("Link errors",[["False positives",m.false_positive_links],["False negatives",m.false_negative_links]],String)+
    '<div class="visual compare"><h3>Test sample · Seed '+m.seed+'</h3><strong>'+m.records+' payments</strong><p>'+m.exceptions+' exceptions · '+m.orphan_bank+' unassigned bank entries · '+m.elapsed_ms+' ms inference</p></div></div>'+
    '<p>Precision measures how many proposed links were correct. Recall measures how many true links were found. F1 balances both. Exact payment links checks the full set of bank records for each payment.</p>';
}
