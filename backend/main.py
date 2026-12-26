from pathlib import Path
from datetime import date, datetime, timezone
from uuid import uuid4
import csv, io, json, sqlite3, os
from collections import Counter
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator
from .dataset import generate
from .engine import reconcile, evaluate, model

ROOT = Path(__file__).resolve().parents[1]
DB = Path(os.getenv("RECONIQ_DB", str(ROOT / "data" / "reconiq.sqlite3")))
FRONTEND = ROOT / "frontend"
app = FastAPI(title="Reconiq AI", version="0.1.1")

class Order(BaseModel):
    order_id: str = Field(min_length=1, max_length=128)
    amount: int = Field(ge=0, le=10**12)
    date: date
class Payment(Order):
    payment_id: str = Field(min_length=1, max_length=128)
    fee: int = Field(ge=0)
    refund: int = Field(ge=0)
    @model_validator(mode="after")
    def check_net(self):
        if self.fee + self.refund > self.amount:
            raise ValueError("fees and refunds exceed gross amount")
        return self
class Settlement(BaseModel):
    settlement_id: str = Field(min_length=1, max_length=128)
    reference: str = Field(default="", max_length=128)
    amount: int = Field(ge=0, le=10**12)
    date: date
class Batch(BaseModel):
    orders: list[Order] = Field(max_length=10000)
    payments: list[Payment] = Field(min_length=1, max_length=10000)
    bank: list[Settlement] = Field(max_length=20000)
    @model_validator(mode="after")
    def unique(self):
        for values, key in [(self.orders,"order_id"), (self.payments,"payment_id"), (self.bank,"settlement_id")]:
            ids = [getattr(v,key) for v in values]
            if len(ids)!=len(set(ids)):
                raise ValueError("duplicate source identifier: "+key)
        return self
class Review(BaseModel):
    payment_id: str
    decision: str
    note: str = Field(min_length=3, max_length=500)

def db():
    DB.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB)
    conn.execute("CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, created TEXT, source TEXT, report TEXT)")
    conn.execute("CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, run_id TEXT, created TEXT, event TEXT, detail TEXT)")
    return conn

def now():
    return datetime.now(timezone.utc).isoformat()

def run(batch, source):
    return save_report(reconcile(batch),source)

def save_report(report,source):
    run_id = uuid4().hex
    report.update(run_id=run_id, source=source, created=now())
    with db() as c:
        c.execute("INSERT INTO runs VALUES (?,?,?,?)",(run_id,report["created"],source,json.dumps(report)))
        c.execute("INSERT INTO audit(run_id,created,event,detail) VALUES (?,?,?,?)",(run_id,now(),"reconciled",json.dumps(report["summary"])))
        for r in report["rows"]:
            if r["method"]=="verified_adjustment":
                detail=dict(payment_id=r["payment_id"],reference=r["adjustment_id"],debit=r["debit"],
                            original_net=r["initial_expected"],credit=r["actual"],reason=r["reason"])
                c.execute("INSERT INTO audit(run_id,created,event,detail) VALUES (?,?,?,?)",(run_id,now(),"verified_adjustment",json.dumps(detail)))
    return report

def lookup(run_id):
    with db() as c:
        row = c.execute("SELECT report FROM runs WHERE id=?", (run_id,)).fetchone()
    if not row:
        raise HTTPException(404,"Run not found")
    return json.loads(row[0])

@app.get("/api/health")
def health():
    return {"status":"ok","service":"reconiq-ai","version":app.version,"mode":"local sandbox","dashboard":"/dashboard"}

@app.post("/api/demo")
def demo(records: int=500, seed: int=42):
    if not 50<=records<=10000:
        raise HTTPException(400,"records must be between 50 and 10000")
    return run(generate(records,seed)[0],"synthetic")

@app.post("/api/reconcile")
def process(batch: Batch):
    return run(batch.model_dump(mode="json"),"custom")

@app.get("/api/runs")
def runs():
    with db() as c:
        return [dict(run_id=r[0],created=r[1],source=r[2],summary=json.loads(r[3])["summary"]) for r in c.execute("SELECT * FROM runs ORDER BY created DESC LIMIT 30")]

@app.get("/api/runs/{run_id}")
def get_run(run_id: str):
    return lookup(run_id)

@app.get("/api/runs/{run_id}/audit")
def audit(run_id: str):
    lookup(run_id)
    with db() as c:
        return [dict(created=r[0],event=r[1],detail=json.loads(r[2])) for r in c.execute("SELECT created,event,detail FROM audit WHERE run_id=? ORDER BY id",(run_id,))]

@app.post("/api/runs/{run_id}/review")
def review(run_id: str, review: Review):
    review.note = review.note.strip()
    if len(review.note) < 3:
        raise HTTPException(422, "Please enter at least 3 characters in the review note.")
    report = lookup(run_id)
    if review.decision not in ("approve_review", "escalate"):
        raise HTTPException(400,"Choose approve_review or escalate")
    if not any(r["payment_id"]==review.payment_id and r["status"]!="matched" for r in report["rows"]):
        raise HTTPException(404,"Exception not found")
    with db() as c:
        c.execute("INSERT INTO audit(run_id,created,event,detail) VALUES (?,?,?,?)",(run_id,now(),"human_review",review.model_dump_json()))
    return {"status":"recorded","financial_action":False}

@app.get("/api/evaluation")
def evaluation(records:int=1000):
    if not 50<=records<=10000:
        raise HTTPException(400,"records must be between 50 and 10000")
    return evaluate(records,99)

@app.get("/api/runs/{run_id}/report.csv")
def export(run_id: str):
    report=lookup(run_id)
    return csv_report(report)

def csv_report(report):
    output=io.StringIO()
    fields=[k for k in report["rows"][0] if k!="lines"]
    writer=csv.DictWriter(output,fieldnames=fields)
    writer.writeheader()
    for row in report["rows"]:
        # Neutralize spreadsheet formula injection from custom identifiers.
        def safe(v):
            if isinstance(v,list): v="|".join(map(str,v))
            return "'"+v if isinstance(v,str) and v.startswith(("=","+","-","@","\t","\r")) else v
        writer.writerow({k:safe(v) for k,v in row.items() if k in fields})
    return StreamingResponse(iter([output.getvalue()]),media_type="text/csv",headers={"Content-Disposition":'attachment; filename="reconciliation.csv"'})

# Serve the real dashboard explicitly. Keep static files under a separate prefix
# so the frontend never intercepts missing API paths.
@app.get("/", include_in_schema=False)
@app.get("/dashboard", include_in_schema=False)
def dashboard():
    return FileResponse(FRONTEND / "index.html", media_type="text/html",
                        headers={"Cache-Control": "no-cache"})

# Compatibility with the initial dashboard's asset URLs.
@app.get("/style.css", include_in_schema=False)
def legacy_css():
    return FileResponse(FRONTEND / "style.css", media_type="text/css")

@app.get("/app.js", include_in_schema=False)
def legacy_js():
    return FileResponse(FRONTEND / "app.js", media_type="text/javascript")

app.mount("/assets", StaticFiles(directory=FRONTEND), name="frontend-assets")

from fastapi import WebSocket, WebSocketDisconnect, Response
from itertools import islice
from time import perf_counter
from .controller import ledger, investigate, summarise, analyse
from .engine import benchmark
from .reports import make_pdf, answer


@app.websocket("/api/live")
async def stream(socket: WebSocket, records: int=500, group: int=10, rate: int=20, seed: int=42):
    await live_stream(socket,records,group,rate,seed,hosted=False)

async def live_stream(socket,records,group,rate,seed,*,hosted):
    origin = socket.headers.get("origin")
    if origin and origin not in ("http://"+socket.headers.get("host",""), "https://"+socket.headers.get("host","")):
        await socket.close(code=1008)
        return
    await socket.accept()
    if not (50<=records<=10000 and group in (1,5,10,25) and 0<=rate<=100):
        await socket.close(code=1008)
        return
    source=ledger(records, group, rate, seed)
    rows=[]
    elapsed=0
    processed=0
    try:
        while processed<records:
            if await socket.receive_text()!="next":
                await socket.close()
                return
            chunk=list(islice(source, max(1,50//group)))
            start=perf_counter()
            new=[investigate(*item) for item in chunk]
            elapsed+=perf_counter()-start
            rows.extend(new)
            processed+=sum(len(r["lines"]) for r in new)
            await socket.send_json(dict(processed=processed,items=[{k:r[k] for k in
                ("payment_id","expected","actual","status","method")} for r in new]))
        # The client can discard a paused preview before committing the final run.
        if await socket.receive_text()=="save":
            if hosted:
                await socket.send_json(dict(run_id=uuid4().hex, recipe=dict(
                    source="grouped",created=now(),records=records,group=group,
                    rate=rate,seed=seed,elapsed_ms=round(elapsed*1000,2))))
            else:
                result=save_report(summarise(rows,elapsed),"grouped")
                await socket.send_json(dict(run_id=result["run_id"]))
        await socket.close()
    except WebSocketDisconnect:
        return


@app.get("/api/benchmark")
def comparison(records:int=1000):
    if records not in (250,1000,2500):
        raise HTTPException(400,"Choose 250, 1000 or 2500 records")
    return benchmark(records)


@app.get("/api/runs/{run_id}/analysis")
def analysis(run_id:str):
    return analyse(lookup(run_id),audit(run_id))


class Question(BaseModel):
    text:str=Field(min_length=1,max_length=400)
    gemini:bool=False


@app.post("/api/runs/{run_id}/ask")
def ask(run_id:str, question:Question):
    report=lookup(run_id)
    return answer(report, analyse(report,audit(run_id)), question.text, question.gemini)


@app.get("/api/runs/{run_id}/report.{extension}")
def download(run_id:str,extension:str):
    if extension not in ("json","pdf"):
        raise HTTPException(404,"Unknown report format")
    report=lookup(run_id)
    events=audit(run_id)
    return export_report(report,events,extension)

def export_report(report,events,extension):
    packet=dict(report=report, audit=events, analysis=analyse(report,events), evaluation=evaluate(), stress=benchmark(1000))
    content=make_pdf(packet) if extension=="pdf" else json.dumps(packet)
    return Response(content,media_type="application/"+extension,
                    headers={"Content-Disposition":f'attachment; filename="reconiq-{report["run_id"]}.{extension}"'})
