"use strict";
if (document.documentElement.dataset.page === "app") {
const $=id=>document.getElementById(id);
let report=null,page=0,view="overview";
const size=25;
// Some mobile keyboards shrink only the visual viewport, not the layout viewport.
if(window.visualViewport){
 const viewport=window.visualViewport;
 const fitDialog=()=>{
   document.documentElement.style.setProperty("--visible-height",viewport.height+"px");
   const field=document.activeElement;
   if(field?.matches("dialog[open] textarea"))field.scrollIntoView({block:"nearest"});
 };
 viewport.addEventListener("resize",fitDialog);
 fitDialog();
}
const money=n=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(n/100);
const label=s=>s.replaceAll("_"," ");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function message(s,error=false){$("message").textContent=s;$("message").classList.toggle("error",error)}
const browserStore=document.documentElement.dataset.hosted ? hostedStore() : null;
if(browserStore){
 document.querySelector(".sandbox").textContent="Browser sandbox";
 $("remote").closest("label").hidden=true;
 $("runbar").insertAdjacentHTML("beforebegin",'<p class="hosted-info">Synthetic data only · History stays in this browser. Inputs are sent to the server for processing. <button id="clearSaved">Clear history</button></p>');
 $("clearSaved").onclick=async()=>{
   if(confirm("Clear all Reconiq runs and review notes in this browser?")){
     try{await browserStore.clear();location.reload()}catch(e){message(e.message,true)}
   }
 };
 document.addEventListener("click",async e=>{
   const link=e.target.closest('a[href^="/api/runs/"]');
   if(!link)return;
   e.preventDefault();
   const match=link.pathname.match(/^\/api\/runs\/([a-f0-9]{32})\/report\.(pdf|csv|json)$/);
   if(!match)return;
   try{await browserStore.download(match[1],match[2])}catch(err){message(err.message,true)}
 });
}
function api(path,opts){return browserStore?browserStore.api(path,opts,request):request(path,opts)}
async function request(path,opts){const res=await fetch(path,opts);if(!res.ok){const body=await res.json().catch(()=>null);throw Error(typeof body?.detail==="string"?body.detail:body?.detail?.[0]?.msg || "Request failed ("+res.status+"). Please check your input.")}return res.json()}
const metric=(name,value,sub="")=>'<div class="metric"><span>'+esc(name)+'</span><strong>'+esc(value)+'</strong><small>'+esc(sub)+'</small></div>';
// Keep the same columns, values and controls in table and stacked layouts.
function dataTable(headers, cells) {
 const head=headers.map(name=>'<th scope="col">'+name+'</th>').join("");
 const rows=cells.map(values=>'<tr>'+values.map((value,i)=>
   '<td data-label="'+headers[i]+'"><span class="cell-value">'+value+'</span></td>'
 ).join("")+'</tr>').join("");
 return '<table><thead><tr>'+head+'</tr></thead><tbody>'+rows+'</tbody></table>';
}
function table(rows){
 if(!rows.length)return '<p>No records found.</p>';
 return dataTable(["Payment / payout","Expected net","Bank credit","Difference","Status","Evidence"],
   rows.map(r=>[esc(r.payment_id),money(r.expected),money(r.actual),money(r.difference),
    '<span class="pill '+esc(r.status)+'">'+esc(label(r.status))+'</span>',
    '<button data-payment="'+esc(r.payment_id)+'" aria-label="Investigate '+esc(r.payment_id)+'">Investigate</button>']));
}
function render(){
 if(!report)return;
 const s=report.summary;
 updateDesk();
 const grouped=report.source==="grouped";
 $("kpis").innerHTML=[metric(grouped?"Payout groups":"Processed payments",s.total,"Current reconciliation"),metric(grouped?"Matched groups":"Matched payments",s.matched,((s.matched/s.total)*100).toFixed(1)+"% match rate"),metric("Exceptions",s.exceptions,"Require review"),metric("Unassigned bank entries",s.orphan_bank,"Independent bank records")].join("");
 const entries=Object.entries(s.status_counts).sort((a,b)=>(b[0]==="matched")-(a[0]==="matched")||b[1]-a[1]);
 $("chart").innerHTML=entries.map(([status,count])=>
   '<button data-status="'+esc(status)+'"><span>'+esc(label(status))+'</span><b>'+count+'</b> ↗</button>'
 ).join("");
 $("position").innerHTML='<span>Net difference</span><strong>'+money(s.difference)+'</strong>'+
   [["Expected net",money(s.expected)],["Linked bank credits",money(s.actual)],["Inference time",s.elapsed_ms+" ms"]]
   .map(([k,v])=>'<div><span>'+esc(k)+'</span><b>'+esc(v)+'</b></div>').join("");
 $("range").value="0";
 for(const option of $("range").options) option.disabled=Number(option.value)>=s.total;
 drawBatch(report.rows,money);
 $("exceptions").innerHTML=table(report.rows.filter(r=>r.status!=="matched").slice(0,8));
 const options=["all","exceptions",...Object.keys(s.status_counts)];
 $("filter").innerHTML=options.map(v=>'<option value="'+esc(v)+'">'+esc(v==="all"?"All statuses":v==="exceptions"?"Exceptions only":label(v))+'</option>').join("");
 $("download").href="/api/runs/"+report.run_id+"/report.csv";
 $("orphans").innerHTML='<p>'+report.orphan_bank.length+' unassigned bank entries</p>'+report.orphan_bank.map(b=>'<div class="position-row"><span>'+esc(b.settlement_id)+' · '+esc(b.date)+'</span><b>'+money(b.amount)+'</b></div>').join("");
 page=0;$("search").value="";renderTable();
 message((grouped?"Synthetic · "+s.payments+" payments · Grouped":report.source==="synthetic"?"Synthetic":"Imported")+" batch · "+s.total+(grouped?" payouts · ":" payments · ")+new Date(report.created).toLocaleString()+" · Run "+report.run_id.slice(0,8));
}
function renderTable(){if(!report)return;const query=$("search").value.toLowerCase(),filter=$("filter").value;
 const rows=report.rows.filter(r=>(r.payment_id+" "+r.order_id+" "+(r.lines?.map(x=>x.id+" "+x.order).join(" ")||"")).toLowerCase().includes(query)&&(filter==="all"||filter==="exceptions"&&r.status!=="matched"||r.status===filter));
 $("insights").innerHTML=transactionStats(rows,money);
 const pages=Math.max(1,Math.ceil(rows.length/size));page=Math.min(page,pages-1);
 $("table").innerHTML=table(rows.slice(page*size,(page+1)*size));
 $("pagination").innerHTML='<button id="prev" '+(page===0?"disabled":"")+'>Previous</button><span>Page '+(page+1)+' of '+pages+' · '+rows.length+' records</span><button id="next" '+(page===pages-1?"disabled":"")+'>Next</button>';
 $("prev").onclick=()=>{page--;renderTable()};$("next").onclick=()=>{page++;renderTable()};
}
async function renderAudit(){
  if(!report) return;
  const id=report.run_id;
  $("progress").innerHTML="";
  $("audit-list").textContent="Loading history…";
  try {
    const events=await api("/api/runs/"+id+"/audit");
    if(report.run_id!==id) return;
    $("progress").innerHTML=reviewStats(events,report.summary.exceptions);
    $("queue").onclick=()=>filterTransactions("exceptions");
    $("audit-list").innerHTML=events.reverse().map(({event,created,detail:d})=>{
      const review=event==="human_review";
      const auto=event==="verified_adjustment";
      const title=auto?"Closed · "+d.payment_id:review ? (d.decision==="escalate"?"Escalated":"Reviewed")+" · "+d.payment_id : "Reconciliation completed";
      const info=auto?d.reference+" · Chargeback "+money(d.debit)+" · Credit "+money(d.credit):review ? d.note || "No review note" :
        d.total+" records · "+d.matched+" matched · "+d.exceptions+" exceptions · Net difference "+money(d.difference);
      return '<div class="audit-row"><b>'+esc(title)+'</b><p>'+esc(new Date(created).toLocaleString())+
        '</p><p>'+esc(info)+'</p>'+(review||auto?'<button data-payment="'+esc(d.payment_id)+'">Inspect payment ↗</button>':'')+'<details><summary>Event data</summary><pre>'+
        esc(JSON.stringify(d,null,2))+'</pre></details></div>';
    }).join("");
  } catch(e) { $("audit-list").textContent=e.message }
}
function navigate(name){view=name;document.querySelectorAll("main section").forEach(s=>s.hidden=s.id!==name);document.querySelectorAll(".nav").forEach(b=>{b.classList.toggle("active",b.dataset.view===name);b.setAttribute("aria-pressed",String(b.dataset.view===name))});$("heading").textContent={overview:"Reconciliation overview",transactions:"Transaction workspace",audit:"Audit trail",live:"Live simulator",control:"Finance desk",evaluation:"Model evaluation"}[name];window.scrollTo(0,0);if(name==="audit")renderAudit();if(name==="control")loadAnalysis();if(name==="evaluation"&&!evaluated)evaluateSample();if(name==="overview"&&report)drawBatch(report.rows,money)}
async function process(path,opts){
 $("history").disabled=$("startLive").disabled=true;
 $("run").disabled=$("import").disabled=$("simulate").disabled=true;
 message("Processing batch…");
 try{
   report=await api(path,opts);
   endGuide();
   render();
   navigate("overview");
   return true;
 }catch(e){message(e.message,true);return false}
 finally{$("history").disabled=$("startLive").disabled=$("run").disabled=$("import").disabled=$("simulate").disabled=false}
}
let guided=null;
const steps=["Overview","Transactions","Investigation","Audit trail","Model evaluation"];
function guide(stage) {
  if (!guided) return;
  const r=guided;
  const texts=[
    "Find the "+label(r.status)+" cases in the batch. Follow "+r.payment_id+" through reconciliation.",
    "Compare expected and credited amounts for "+r.payment_id+".",
    "Open "+r.payment_id+" and record a review or escalation with evidence.",
    "Check the decision and timestamp for "+r.payment_id+".",
    "Compare precision and recall on a separate synthetic dataset."
  ];
  const actions=["Filter cases","Investigate "+r.payment_id,"Resume review","Evaluate model","Finish simulation"];
  $("guide").hidden=false;
  $("guide").innerHTML='<div><div class="stages">'+steps.map((name,i)=>
    '<span class="'+(i===stage?'present':i<stage?'done':'')+'">'+(i<stage?'✓':i+1)+' '+name+'</span>'
  ).join("")+'</div><p>'+esc(texts[stage])+'</p></div><div class="actions"><button class="primary" id="advance">'+esc(actions[stage])+'</button><button id="quit">Exit</button></div>';
  $("quit").onclick=endGuide;
  $("advance").onclick=()=>{
    if(stage===0){filterTransactions(r.status);guide(1)}
    else if(stage<=2){filterTransactions(r.status);guide(2);details(r.payment_id)}
    else if(stage===3){navigate("evaluation");guide(4)}
    else {endGuide();navigate("overview")}
  };
}
function endGuide(){guided=null;$("guide").hidden=true}
$("simulate").onclick=()=>$("setup").showModal();
$("begin").onclick=async()=>{
  const scenario=$("scenario").value;
  $("setup").close();
  const ok=await process("/api/demo?records=500&seed=42",{method:"POST"});
  if(!ok)return;
  guided=report.rows.find(r=>r.status===scenario);
  if(guided)guide(0);
  else message("This batch has no cases of that type. Choose another simulation.",true);
};

function details(id){
 const r=report.rows.find(x=>x.payment_id===id);
 if(!r)return;
 const run=report.run_id;
 const fields=[["Merchant order",r.order_id],["Gross",money(r.gross)],["Fees",money(r.fee)],["Refunds",money(r.refund)],
   ["Match method",r.method],["ML confidence",r.confidence===null?"Not applicable":(r.confidence*100).toFixed(1)+"%"],
   ["Bank record IDs",r.settlement_ids.join(", ")||"None"]];
 if(r.payment_date){
   fields.splice(1,0,["Payment date",r.payment_date]);
   fields.pop();
   if(!r.settlement_ids.length)fields.push(["Bank record IDs","No linked credit"]);
   r.settlement_ids.forEach((sid,i)=>fields.push(["Bank credit · "+r.settlement_dates[i],sid+" · "+money(r.settlement_amounts[i])]));
 }
 $("detail-content").innerHTML='<div class="overline">PAYMENT EVIDENCE</div><h2 id="payment-title">'+esc(id)+
   ' <span class="pill '+esc(r.status)+'">'+esc(label(r.status))+'</span></h2>'+
   comparison("Difference · "+money(r.difference),[["Expected net",r.expected],["Bank credit",r.actual]],money)+
   '<p>'+esc(r.reason)+'</p><div class="facts">'+fields.map(([k,v])=>'<div>'+k+'<b>'+esc(v)+'</b></div>').join("")+
   '</div><p>'+esc(r.action)+'</p>'+(r.status==="matched"?"":`
   <label for="note">Review note</label>
   <textarea id="note" required minlength="3" maxlength="500" aria-describedby="review-status" placeholder="Describe what you checked (3–500 characters)" rows="2"></textarea>
   <div class="actions"><button id="approve" class="primary">Mark reviewed</button><button id="escalate">Escalate</button></div>
   <p id="review-status" role="status"></p><button hidden id="see-audit">View audit trail →</button>`);
 if(r.lines){
   $("detail-content").insertAdjacentHTML("afterbegin",groupEvidence(r));
 }
 if(r.status!=="matched"){
   const note=$("note"),status=$("review-status"),approve=$("approve"),escalate=$("escalate"),audit=$("see-audit");
   if(guided===r) note.value=r.reason+" Expected "+money(r.expected)+", credited "+money(r.actual)+".";
   audit.onclick=()=>{$("detail").close();navigate("audit");if(guided===r)guide(3)};
   for(const [button,decision] of [[approve,"approve_review"],[escalate,"escalate"]]){
     button.onclick=async()=>{
       const text=note.value.trim();
       if(text.length<3){
         status.textContent="Please add a review note of at least 3 characters.";
         note.focus();
         return;
       }
       approve.disabled=escalate.disabled=note.disabled=true;
       status.textContent="Saving decision…";
       try{
         await api("/api/runs/"+run+"/review",{method:"POST",headers:{"Content-Type":"application/json"},
           body:JSON.stringify({payment_id:r.payment_id,decision,note:text})});
         status.textContent="Decision recorded. No money moved.";
         audit.hidden=false;
         if(report.run_id===run && view==="control")loadAnalysis();
         if(report.run_id===run && view==="audit")renderAudit();
         if(guided===r && report.run_id===run){
           if($("detail").open && $("note")===note)$("detail").close();
           navigate("audit");guide(3);
         }
       }catch(e){approve.disabled=escalate.disabled=note.disabled=false;status.textContent=e.message}
     };
   }
 }
 $("detail").showModal();
 $("detail").scrollTop=0;
}
document.querySelectorAll(".nav").forEach(b=>b.onclick=()=>navigate(b.dataset.view));
function filterTransactions(status){
 if(!report) return;
 navigate("transactions");
 page=0;
 $("search").value="";
 $("filter").value=status;
 renderTable();
}
$("all").onclick=()=>filterTransactions("exceptions");
$("chart").onclick=e=>{
 const row=e.target.closest("[data-status]");
 if(row) filterTransactions(row.dataset.status);
};
$("range").onchange=()=>{if(report) drawBatch(report.rows,money)};
new ResizeObserver(()=>{if(report && view==="overview") drawBatch(report.rows,money)}).observe($("plot"));
$("run").onclick=()=>process("/api/demo?records=500",{method:"POST"});
$("import").onclick=()=>$("file").click();
$("file").onchange=async()=>{try{const f=$("file").files[0];if(!f)return;if(f.size>10*1024*1024)throw Error("Max file size: 10 MB");const data=JSON.parse(await f.text());await process("/api/reconcile",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)})}catch(e){message(e.message,true)}finally{$("file").value=""}};
$("search").oninput=$("filter").onchange=()=>{page=0;renderTable()};
document.addEventListener("click",e=>{const b=e.target.closest("[data-payment]");if(b&&report)details(b.dataset.payment)});
function groupEvidence(r){
  return '<details class="payout"><summary>'+r.lines.length+' payments · Expand payout calculation</summary>'+
    r.lines.map(x=>'<p>'+esc(x.id)+' / '+esc(x.order)+' · '+money(x.gross)+' less fee '+money(x.fee)+', tax '+money(x.tax)+', refund '+money(x.refund)+'</p>').join("")+
    '<b>Tax '+money(r.tax)+' · Original net '+money(r.initial_expected)+' · Chargeback '+money(r.debit)+' '+esc(r.adjustment_id)+'</b></details>';
}

let desk=null, generation=0;
function updateDesk(){
  desk=null;
  const id=report.run_id,s=report.summary;
  $("speed").textContent=(s.elapsed_ms?Math.round(1000*s.total/s.elapsed_ms).toLocaleString()+" records/sec":"Under timer resolution")+" · engine only";
  $("answer").textContent="";
  $("question").value="";
  $("reports").innerHTML=["pdf","json","csv"].map(ext=>'<a class="button" href="/api/runs/'+id+'/report.'+ext+'">'+ext.toUpperCase()+' ↓</a>').join("");
  api("/api/runs").then(runs=>{
    if(report.run_id!==id)return;
    $("history").innerHTML=runs.map(x=>'<option value="'+x.run_id+'" '+(id===x.run_id?'selected':'')+'>'+esc(x.source)+' · '+new Date(x.created).toLocaleString()+' · '+x.run_id.slice(0,6)+'</option>').join("");
  }).catch(e=>message(e.message,true));
  if(view==="control")loadAnalysis();
}
$("history").onchange=()=>process("/api/runs/"+$("history").value);
function cases(){
  if(!desk)return;
  const list=desk.queue.filter(x=>!$("caseFilter").value||x.state===$("caseFilter").value);
  $("cases").innerHTML=list.map(x=>'<button class="case" data-payment="'+esc(x.id)+'"><span>'+esc(x.id)+'<small>'+esc(label(x.status))+' · '+x.state+'</small></span><span>'+money(x.exposure)+'<small>'+x.priority+' priority ↗</small></span></button>').join("")||"<p>No cases in this selection.</p>";
}
$("caseFilter").onchange=cases;
async function loadAnalysis(){
  if(!report)return;
  desk=null;
  const id=report.run_id,version=++generation;
  $("cases").textContent="Checking evidence…";
  $("forecast").textContent=$("impact").textContent="";
  try{
    const data=await api("/api/runs/"+id+"/analysis");
    if(report.run_id!==id||version!==generation)return;
    desk=data;
    const s=report.summary;
    $("impact").innerHTML=comparison("Unresolved amounts",[["Shortfalls",data.shortfall],["Excess credits",data.excess]],money)+
      '<div class="visual compare"><h3>Matched credits</h3><strong>'+money(data.verified)+'</strong><p>'+s.matched+' automatically matched · '+data.adjusted+' explained by adjustment</p></div>'+
      breakdown("Matching methods",Object.entries(data.methods).map(([k,v],i)=>[esc(label(k)),v,["#69e6bc","#deb173","#98bcf5","#eb927a","#a5a5de"][i%5]]),s.total,"records");
    cases();
    $("forecast").innerHTML=data.forecast.length?comparison("Projected linked credits",data.forecast.map(d=>[d.date,d.amount]),money)+
      '<p>Mean of the previous four matching weekdays, counting absent dates as zero. Excludes expenses and unassigned credits. Simulation only.</p>':"<p>Needs 28 days of linked credit history. Older runs may lack credit dates.</p>";
  }catch(e){$("cases").textContent=e.message}
}
$("prompts").onclick=e=>{
 if(e.target.tagName==="BUTTON"){$("question").value=e.target.textContent;$("ask").requestSubmit()}
};
let questionNumber=0;
$("ask").onsubmit=async e=>{
  e.preventDefault();
  if(!report)return;
  const id=report.run_id, seq=++questionNumber;
  $("answer").textContent="Checking the ledger…";
  try{
    const a=await api("/api/runs/"+id+"/ask",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:$("question").value,gemini:$("remote").checked})});
    if(report.run_id===id&&seq===questionNumber)$("answer").innerHTML='<small>'+esc(a.route)+'</small><p>'+esc(a.answer)+'</p>'+a.ids.map(pid=>'<button data-payment="'+esc(pid)+'">'+esc(pid)+' ↗</button>').join("");
  }catch(err){if(report.run_id===id&&seq===questionNumber)$("answer").textContent=err.message}
};
let socket=null, timer, paused=false, nextCommand=null;
function controls(active){
  for(const id of ["volume","group","rate","startLive","history","run","import","simulate"])$(id).disabled=active;
  $("resetLive").disabled=false;
  $("pauseLive").disabled=!active;
  $("pauseLive").textContent=paused?"Resume":"Pause";
}
function resetStream(){
  clearTimeout(timer);
  const old=socket;
  socket=null;
  old?.close();
  paused=false;
  nextCommand=null;
  controls(false);
  $("feed").textContent="";
  $("liveTotals").textContent="Waiting for transactions";
  $("liveStatus").textContent="Ready · No funds move";
  $("meter").value=0;
}
function sendNext(){
 if(!paused && nextCommand && socket?.readyState===1){
   if(nextCommand==="save"){
     $("pauseLive").disabled=$("resetLive").disabled=true;
     $("liveStatus").textContent="Saving the completed ledger…";
   }
   socket.send(nextCommand);
   nextCommand=null;
 }
}
$("resetLive").onclick=resetStream;
$("pauseLive").onclick=()=>{
 paused=!paused;
 clearTimeout(timer);
 controls(true);
 $("liveStatus").textContent=paused?"Paused · Preview only":"Receiving payouts…";
 if(!paused)sendNext();
};
$("startLive").onclick=()=>{
 if(!$("rate").value||!$("rate").reportValidity())return;
 resetStream();
 controls(true);
 const total=Number($("volume").value);
 let matched=0, count=0, closed=0, recent=[];
 const url=new URL("/api/live",location.href);
 url.protocol=location.protocol==="https:"?"wss:":"ws:";
 url.search=new URLSearchParams({records:total,group:$("group").value,rate:$("rate").value,seed:Date.now()});
 const ws=socket=new WebSocket(url);
 $("liveStatus").textContent="Connecting…";
 ws.onopen=()=>{if(ws===socket){nextCommand="next";sendNext()}};
 ws.onmessage=async e=>{
   if(ws!==socket)return;
   const packet=JSON.parse(e.data);
   if(packet.run_id){
     socket=null;
     controls(false);
     if(browserStore){
       try{await browserStore.save(packet)}catch(error){$("liveStatus").textContent=error.message;return}
     }
     $("liveStatus").textContent="Saved · "+packet.run_id.slice(0,8);
     await process("/api/runs/"+packet.run_id);
     return;
   }
   for(const r of packet.items){
     count++;
     matched+=Number(r.status==="matched");
     closed+=Number(r.method==="verified_adjustment");
   }
   recent=packet.items.slice().reverse().concat(recent).slice(0,8);
   $("feed").innerHTML=recent.map(r=>'<div class="case"><span>'+esc(r.payment_id)+'<small>'+esc(label(r.method))+'</small></span><span>'+money(r.actual)+'<small>'+esc(label(r.status))+'</small></span></div>').join("");
   $("meter").value=100*packet.processed/total;
   $("liveTotals").textContent=matched+" matched · "+(count-matched)+" flagged";
   $("liveStatus").textContent=(paused?"Paused · ":"")+packet.processed+" / "+total+" payments · "+closed+" adjustments verified";
   nextCommand=packet.processed===total?"save":"next";
   if(!paused)timer=setTimeout(sendNext,50000/Number($("pace").value));
 };
 ws.onclose=()=>{
   if(ws===socket){resetStream();$("liveStatus").textContent="Stream interrupted. Check server dependencies and restart."}
 };
};

async function stressTest(n){
 $("stress").textContent="Comparing five approaches on identical noisy data…";
 try{
   const b=await api("/api/benchmark?records="+n);
   const h=b.results.at(-1), base=b.results[0], m=h.matrix;
   const pct=v=>(100*v).toFixed(2)+"%";
   const names=["Reference only","Logistic + reference","Random forest + guards","Gradient boosting + guards","Guarded logistic (active)"];
   const points=b.curve.map(x=>[x.recall,x.precision]);
   const lo=Math.min(...points.flat())-.01;
   const scale=v=>20+200*(v-lo)/(1.01-lo);
   const xy=points.map(([r,p])=>scale(r)+","+(240-scale(p))).join(" ");
   $("stress").innerHTML=`
    <h2>Volume comparison · Seed 99</h2>
    <div class="insights">
      ${comparison("Status accuracy (%)",b.scaling.map(x=>[x.records+" payments",x.accuracy*100]),x=>x.toFixed(2)+"%")}
      ${comparison("Engine throughput",b.scaling.map(x=>[x.records+" payments",x.speed]),x=>x.toLocaleString()+" / sec")}
    </div>
    <h2>Stress test · ${n} payments</h2>
    <p>Seed 101 · Every fourth bank reference removed, plus competing deposits. Training time excluded. Scores refer to payment-to-bank links.</p>
    <div class="tablewrap">${dataTable(
      ["Matcher","Correct","False","Missed","Precision","Recall","F1","Records/s"],
      b.results.map((x,i)=>[names[i],x.correct,x.wrong,x.missed,pct(x.precision),pct(x.recall),pct(x.f1),x.speed])
    )}</div>
    <p>Active hybrid vs reference only · ${h.correct-base.correct} additional correct links and ${h.wrong-base.wrong} additional false links. Shared candidates are held for review.</p>
    <div class="insights">
      <div class="visual compare"><h3>Matched vs flagged</h3><div class="matrix">
        <div>Correct matches<b>${m.tp}</b></div><div>Incorrect matches<b>${m.fp}</b></div>
        <div>Incorrect flags<b>${m.fn}</b></div><div>Correct flags<b>${m.tn}</b></div>
      </div><p>Payment status vs synthetic ground truth</p></div>
      ${comparison("Top candidate confidence",h.confidence.map((v,i)=>[i*20+"–"+(i+1)*20+"%",v]),String)}
      <div class="visual compare"><h3>Precision vs recall</h3>
      <svg viewBox="0 0 240 240" width="100%" height="155" aria-label="Recall on horizontal axis, precision on vertical axis">
      <path d="M20 10V220H230" stroke="#96bab4" fill="none"/><polyline points="${xy}" stroke="#85f3c4" stroke-width="2" fill="none"/>
      ${points.map(([r,p])=>'<circle cx="'+scale(r)+'" cy="'+(240-scale(p))+'" r="4" fill="#ffc484"/>').join("")}</svg>
      <details><summary>Threshold · Precision · Recall</summary>${b.curve.map(x=>'<p>'+x.threshold+' · '+pct(x.precision)+' · '+pct(x.recall)+'</p>').join("")}</details></div>
    </div>`;
 }catch(e){$("stress").textContent=e.message}
}

let evaluated=false;
async function evaluateSample(){
 const button=$("evaluate"), sample=$("sample-count");
 if(button.disabled)return;
 button.disabled=sample.disabled=true;
 $("stress").textContent="";
 $("metrics").textContent="Checking proposed links against known synthetic settlements…";
 try{
   const m=await api("/api/evaluation?records="+sample.value);
   $("metrics").innerHTML=evaluationStats(m);
   evaluated=true;
   await stressTest(sample.value);
 }catch(e){$("metrics").textContent=e.message;evaluated=false}
 finally{button.disabled=sample.disabled=false}
}
$("evaluate").onclick=$("sample-count").onchange=evaluateSample;
(async()=>{
 $("history").disabled=$("startLive").disabled=$("run").disabled=$("import").disabled=true;
 try{
   const runs=await api("/api/runs");
   if(runs.length){
     report=await api("/api/runs/"+runs[0].run_id);
     render();
     if(view==="audit")renderAudit();
   }else await process("/api/demo",{method:"POST"});
 }catch(e){message(e.message,true)}
 finally{$("history").disabled=$("startLive").disabled=$("run").disabled=$("import").disabled=$("simulate").disabled=false}
})();
}
