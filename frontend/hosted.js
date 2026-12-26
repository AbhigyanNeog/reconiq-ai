/* Hosted runs belong to this browser and origin. Only validated inputs and
   review decisions are replayed on the stateless Python function. */
function hostedStore() {
  const ready = new Promise((resolve,reject)=>{
    const open=indexedDB.open("reconiq-demo",1);
    open.onupgradeneeded=()=>open.result.createObjectStore("runs",{keyPath:"run_id"});
    open.onsuccess=()=>resolve(open.result);
    open.onerror=()=>reject(open.error);
  });
  async function access(method,value){
    const db=await ready;
    return new Promise((resolve,reject)=>{
      const tx=db.transaction("runs",method==="put"?"readwrite":"readonly");
      const store=tx.objectStore("runs");
      const query=method==="getAll"?store.getAll():method==="clear"?store.clear():store[method](value);
      tx.oncomplete=()=>resolve(query.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  async function replay(action,recipe,question){
    const body=JSON.stringify({recipe,question});
    if(new Blob([body]).size>4200000)throw Error("This demo accepts up to 4 MB. Use the local app for larger imports.");
    const res=await fetch("/api/replay/"+action,{method:"POST",headers:{"Content-Type":"application/json"},body});
    if(!res.ok){
      const detail=(await res.json().catch(()=>({}))).detail;
      throw Error(typeof detail==="string"?detail:detail?.[0]?.msg||"Unable to load this run. Try a smaller batch.");
    }
    return ["csv","json","pdf"].includes(action)?res.blob():res.json();
  }
  async function create(recipe){
    const result=await replay("run",recipe);
    await access("put",{...recipe,elapsed_ms:result.summary.elapsed_ms});
    return result;
  }
  async function api(path,opts,local){
    const url=new URL(path,location.href);
    if(url.pathname==="/api/runs"){
      const runs=await access("getAll");
      return runs.sort((a,b)=>Date.parse(b.created)-Date.parse(a.created)).slice(0,30);
    }
    if(url.pathname==="/api/demo"||url.pathname==="/api/reconcile"){
      return create({run_id:crypto.randomUUID().replaceAll("-",""),created:new Date().toISOString(),
        source:opts.body?"custom":"synthetic",batch:opts.body?JSON.parse(opts.body):undefined,
        records:Number(url.searchParams.get("records")||500),seed:Number(url.searchParams.get("seed")||42),reviews:[]});
    }
    if(!path.startsWith("/api/runs/"))return local(path,opts);
    const [id,action="run"]=path.slice(10).split("/");
    const recipe=await access("get",id);
    if(!recipe)throw Error("Run not found in this browser.");
    if(action==="review"){
      recipe.reviews.push({...JSON.parse(opts.body),created:new Date().toISOString()});
      const result=await replay("review",recipe);
      await access("put",recipe);
      return result;
    }
    return replay(action,recipe,opts?.body?JSON.parse(opts.body):undefined);
  }
  async function download(id,ext){
    const blob=await replay(ext,await access("get",id));
    const link=document.createElement("a");
    link.href=URL.createObjectURL(blob);
    link.download="reconiq-"+id+"."+ext;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  return {api,download,clear:()=>access("clear"),save:packet=>access("put",{...packet.recipe,run_id:packet.run_id,reviews:[]})};
}
