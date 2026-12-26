"use strict";
if (document.documentElement.dataset.page === "app") {
const $=id=>document.getElementById(id);
let report=null,page=0,view="overview";
const size=25;
const money=n=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(n/100);
const label=s=>s.replaceAll("_"," ");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function message(s,error=false){$("message").textContent=s;$("message").classList.toggle("error",error)}
async function api(path,opts){const res=await fetch(path,opts);if(!res.ok){const body=await res.json().catch(()=>null);throw Error(typeof body?.detail==="string"?body.detail:JSON.stringify(body?.detail??res.status))}return res.json()}
const metric=(name,value,sub="")=>'<div class="metric"><span>'+esc(name)+'</span><strong>'+esc(value)+'</strong><small>'+esc(sub)+'</small></div>';
function table(rows){return '<table><thead><tr><th>Payment</th><th>Expected net</th><th>Bank credit</th><th>Difference</th><th>Status</th><th>Evidence</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.payment_id)+'</td><td>'+money(r.expected)+'</td><td>'+money(r.actual)+'</td><td>'+money(r.difference)+'</td><td><span class="pill '+esc(r.status)+'">'+esc(label(r.status))+'</span></td><td><button data-payment="'+esc(r.payment_id)+'">Investigate</button></td></tr>').join("")+'</tbody></table>'+(rows.length?"":"<p>No records found.</p>")}
function render(){
 if(!report)return;
 const s=report.summary;
 $("kpis").innerHTML=[metric("Processed payments",s.total,"Current reconciliation"),metric("Matched payments",s.matched,((s.matched/s.total)*100).toFixed(1)+"% match rate"),metric("Exceptions",s.exceptions,"Require review"),metric("Unassigned bank entries",s.orphan_bank,"Independent bank records")].join("");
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
 $("orphans").innerHTML='<p>'+report.orphan_bank.length+' unassigned bank entries</p>'+report.orphan_bank.slice(0,20).map(b=>'<div class="position-row"><span>'+esc(b.settlement_id)+' · '+esc(b.date)+'</span><b>'+money(b.amount)+'</b></div>').join("");
 page=0;$("search").value="";renderTable();
 message((report.source==="synthetic"?"Synthetic":"Imported")+" batch · "+s.total+" payments · "+new Date(report.created).toLocaleString()+" · Run "+report.run_id.slice(0,8));
}
function renderTable(){if(!report)return;const query=$("search").value.toLowerCase(),filter=$("filter").value;
 const rows=report.rows.filter(r=>(r.payment_id+" "+r.order_id).toLowerCase().includes(query)&&(filter==="all"||filter==="exceptions"&&r.status!=="matched"||r.status===filter));
 const pages=Math.max(1,Math.ceil(rows.length/size));page=Math.min(page,pages-1);
 $("table").innerHTML=table(rows.slice(page*size,(page+1)*size));
 $("pagination").innerHTML='<button id="prev" '+(page===0?"disabled":"")+'>Previous</button><span>Page '+(page+1)+' of '+pages+' · '+rows.length+' records</span><button id="next" '+(page===pages-1?"disabled":"")+'>Next</button>';
 $("prev").onclick=()=>{page--;renderTable()};$("next").onclick=()=>{page++;renderTable()};
}
async function renderAudit(){
  if(!report) return;
  const id=report.run_id;
  $("audit-list").textContent="Loading history…";
  try {
    const events=await api("/api/runs/"+id+"/audit");
    if(report.run_id!==id) return;
    $("audit-list").innerHTML=events.reverse().map(({event,created,detail:d})=>{
      const review=event==="human_review";
      const title=review ? (d.decision==="escalate"?"Escalated":"Reviewed")+" · "+d.payment_id : "Reconciliation completed";
      const info=review ? d.note || "No review note" :
        d.total+" payments · "+d.matched+" matched · "+d.exceptions+" exceptions · Net difference "+money(d.difference);
      return '<div class="audit-row"><b>'+esc(title)+'</b><p>'+esc(new Date(created).toLocaleString())+
        '</p><p>'+esc(info)+'</p><details><summary>Event data</summary><pre>'+
        esc(JSON.stringify(d,null,2))+'</pre></details></div>';
    }).join("");
  } catch(e) { $("audit-list").textContent=e.message }
}
function navigate(name){view=name;document.querySelectorAll("main section").forEach(s=>s.hidden=s.id!==name);document.querySelectorAll(".nav").forEach(b=>b.classList.toggle("active",b.dataset.view===name));$("heading").textContent={overview:"Reconciliation overview",transactions:"Transaction workspace",audit:"Audit trail",evaluation:"Model evaluation"}[name];window.scrollTo(0,0);if(name==="audit")renderAudit();if(name==="overview"&&report)drawBatch(report.rows,money)}
async function process(path,opts){$("run").disabled=true;$("import").disabled=true;message("Processing batch…");try{report=await api(path,opts);render();navigate("overview")}catch(e){message(e.message,true)}finally{$("run").disabled=false;$("import").disabled=false}}
function details(id){const r=report.rows.find(x=>x.payment_id===id);if(!r)return;
 $("detail-content").innerHTML='<h2>'+esc(id)+'</h2><span class="pill '+esc(r.status)+'">'+esc(label(r.status))+'</span><p>'+esc(r.reason)+'</p>'+[["Merchant order",r.order_id],["Gross",money(r.gross)],["Fees",money(r.fee)],["Refunds",money(r.refund)],["Expected net",money(r.expected)],["Bank credit",money(r.actual)],["Match method",r.method],["ML confidence",r.confidence===null?"Not applicable":(r.confidence*100).toFixed(1)+"%"],["Bank record IDs",r.settlement_ids.join(", ")||"None"]].map(([k,v])=>'<div class="position-row"><span>'+esc(k)+'</span><b>'+esc(v)+'</b></div>').join("")+'<p>'+esc(r.action)+'</p>'+(r.status==="matched"?"":'<label for="note">Review note</label><textarea id="note" minlength="3" maxlength="500" placeholder="Document your evidence (3–500 characters)" rows="3"></textarea><div class="actions"><button id="approve" class="primary">Mark reviewed</button><button id="escalate">Escalate</button></div><p id="review-status" role="status"></p>');
 if(r.status!=="matched"){for(const [id,decision] of [["approve","approve_review"],["escalate","escalate"]]){$(id).onclick=async()=>{$("approve").disabled=$("escalate").disabled=true;try{await api("/api/runs/"+report.run_id+"/review",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({payment_id:r.payment_id,decision,note:$("note").value})});$("review-status").textContent="Review recorded in audit trail. No money was moved."}catch(e){$("approve").disabled=$("escalate").disabled=false;$("review-status").textContent=e.message}}}}
 $("detail").showModal();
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
$("evaluate").onclick=async()=>{const b=$("evaluate");b.disabled=true;$("metrics").textContent="Evaluating…";try{const m=await api("/api/evaluation");$("metrics").innerHTML=[metric("Link precision",(m.link_precision*100).toFixed(2)+"%"),metric("Link recall",(m.link_recall*100).toFixed(2)+"%"),metric("Link F1",(m.link_f1*100).toFixed(2)+"%"),metric("Status accuracy",(m.status_accuracy*100).toFixed(2)+"%"),metric("False positive links",m.false_positive_links),metric("False negative links",m.false_negative_links),metric("Test payments",m.records),metric("Inference time",m.elapsed_ms+" ms")].join("")}catch(e){$("metrics").textContent=e.message}finally{b.disabled=false}};
(async()=>{try{const runs=await api("/api/runs");if(runs.length){report=await api("/api/runs/"+runs[0].run_id);render()}else await process("/api/demo",{method:"POST"})}catch(e){message(e.message,true)}})();
}
