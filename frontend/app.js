"use strict";
if (document.documentElement.dataset.page === "app") {
const $=id=>document.getElementById(id);
let report=null,page=0,view="overview";
const size=25;
const money=n=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(n/100);
const label=s=>s.replaceAll("_"," ");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function message(s,error=false){$("message").textContent=s;$("message").classList.toggle("error",error)}
async function api(path,opts){const res=await fetch(path,opts);if(!res.ok){const body=await res.json().catch(()=>null);throw Error(typeof body?.detail==="string"?body.detail:body?.detail?.[0]?.msg || "Request failed ("+res.status+"). Please check your input.")}return res.json()}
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
      const title=review ? (d.decision==="escalate"?"Escalated":"Reviewed")+" · "+d.payment_id : "Reconciliation completed";
      const info=review ? d.note || "No review note" :
        d.total+" payments · "+d.matched+" matched · "+d.exceptions+" exceptions · Net difference "+money(d.difference);
      return '<div class="audit-row"><b>'+esc(title)+'</b><p>'+esc(new Date(created).toLocaleString())+
        '</p><p>'+esc(info)+'</p>'+(review?'<button data-payment="'+esc(d.payment_id)+'">Inspect payment ↗</button>':'')+'<details><summary>Event data</summary><pre>'+
        esc(JSON.stringify(d,null,2))+'</pre></details></div>';
    }).join("");
  } catch(e) { $("audit-list").textContent=e.message }
}
function navigate(name){view=name;document.querySelectorAll("main section").forEach(s=>s.hidden=s.id!==name);document.querySelectorAll(".nav").forEach(b=>b.classList.toggle("active",b.dataset.view===name));$("heading").textContent={overview:"Reconciliation overview",transactions:"Transaction workspace",audit:"Audit trail",evaluation:"Model evaluation"}[name];window.scrollTo(0,0);if(name==="audit")renderAudit();if(name==="evaluation"&&!evaluated)evaluateSample();if(name==="overview"&&report)drawBatch(report.rows,money)}
async function process(path,opts){
 $("run").disabled=$("import").disabled=$("simulate").disabled=true;
 message("Processing batch…");
 try{
   report=await api(path,opts);
   endGuide();
   render();
   navigate("overview");
   return true;
 }catch(e){message(e.message,true);return false}
 finally{$("run").disabled=$("import").disabled=$("simulate").disabled=false}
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
let evaluated=false;
async function evaluateSample(){
 const button=$("evaluate"), sample=$("sample-count");
 if(button.disabled)return;
 button.disabled=sample.disabled=true;
 $("metrics").textContent="Checking proposed links against known synthetic settlements…";
 try{
   const m=await api("/api/evaluation?records="+sample.value);
   $("metrics").innerHTML=evaluationStats(m);
   evaluated=true;
 }catch(e){$("metrics").textContent=e.message;evaluated=false}
 finally{button.disabled=sample.disabled=false}
}
$("evaluate").onclick=$("sample-count").onchange=evaluateSample;
(async()=>{
 $("run").disabled=$("import").disabled=true;
 try{
   const runs=await api("/api/runs");
   if(runs.length){
     report=await api("/api/runs/"+runs[0].run_id);
     render();
     if(view==="audit")renderAudit();
   }else await process("/api/demo",{method:"POST"});
 }catch(e){message(e.message,true)}
 finally{$("run").disabled=$("import").disabled=$("simulate").disabled=false}
})();
}
