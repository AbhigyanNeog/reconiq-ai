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
    report = reconcile(batch)
    run_id = uuid4().hex
    report.update(run_id=run_id, source=source, created=now())
    with db() as c:
        c.execute("INSERT INTO runs VALUES (?,?,?,?)",(run_id,report["created"],source,json.dumps(report)))
        c.execute("INSERT INTO audit(run_id,created,event,detail) VALUES (?,?,?,?)",(run_id,now(),"reconciled",json.dumps(report["summary"])))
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
    output=io.StringIO()
    fields=list(report["rows"][0])
    writer=csv.DictWriter(output,fieldnames=fields)
    writer.writeheader()
    for row in report["rows"]:
        # Neutralize spreadsheet formula injection from custom identifiers.
        def safe(v):
            if isinstance(v,list): v="|".join(map(str,v))
            return "'"+v if isinstance(v,str) and v.startswith(("=","+","-","@","\t","\r")) else v
        writer.writerow({k:safe(v) for k,v in row.items()})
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
