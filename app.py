"""Stateless Vercel entrypoint. The local launcher still uses backend.main."""
from datetime import datetime
from time import perf_counter
from typing import Literal
from fastapi import FastAPI, HTTPException, WebSocket
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from backend import main as local
from backend.controller import ledger, investigate, summarise, analyse
from backend.reports import answer

app = FastAPI(title="Reconiq AI · synthetic sandbox", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.mount("/assets", StaticFiles(directory=local.FRONTEND), name="frontend")


@app.get("/")
@app.get("/dashboard")
def home():
    html=(local.FRONTEND/"index.html").read_text(encoding="utf-8")
    return HTMLResponse(html.replace('<html lang="en">','<html lang="en" data-hosted="true">'),
                        headers={"Cache-Control":"no-cache"})
app.get("/api/benchmark")(local.comparison)
app.get("/api/evaluation")(local.evaluation)


@app.get("/api/health")
def health():
    return {**local.health(), "mode":"browser sandbox", "storage":"indexeddb"}


@app.websocket("/api/live")
async def live(socket: WebSocket, records:int=500, group:int=10, rate:int=20, seed:int=42):
    await local.live_stream(socket,records,group,rate,seed,hosted=True)


class Decision(local.Review):
    created: datetime


class Recipe(BaseModel):
    run_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    created: datetime
    source: Literal["grouped", "synthetic", "custom"]
    records: int = Field(500, ge=50, le=10000)
    seed: int = Field(42, ge=0, le=2**53)
    group: Literal[1,5,10,25] = 10
    rate: int = Field(20, ge=0, le=100)
    elapsed_ms: float | None = Field(None, ge=0, allow_inf_nan=False)
    batch: local.Batch | None = None
    reviews: list[Decision] = Field(default_factory=list, max_length=5000)


def replay(data):
    if data.source=="grouped":
        start=perf_counter()
        rows=[investigate(*item) for item in ledger(data.records,data.group,data.rate,data.seed)]
        report=summarise(rows,perf_counter()-start)
    else:
        if data.source=="custom":
            if not data.batch:
                raise HTTPException(422,"Supply the imported batch.")
            batch=data.batch.model_dump(mode="json")
        else:
            batch=local.generate(data.records,data.seed)[0]
        report=local.reconcile(batch)
    report.update(run_id=data.run_id,created=data.created.isoformat(),source=data.source)
    if data.elapsed_ms is not None:
        report["summary"]["elapsed_ms"]=data.elapsed_ms
    return report


def history(report,reviews):
    created=report["created"]
    events=[dict(created=created,event="reconciled",detail=report["summary"])]
    exceptions=set()
    for row in report["rows"]:
        if row["status"]!="matched":
            exceptions.add(row["payment_id"])
        if row["method"]=="verified_adjustment":
            events.append(dict(created=created,event="verified_adjustment",detail=dict(
                payment_id=row["payment_id"],reference=row["adjustment_id"],debit=row["debit"],
                original_net=row["initial_expected"],credit=row["actual"],reason=row["reason"])))
    for d in reviews:
        if d.payment_id not in exceptions or d.decision not in ("approve_review","escalate") or len(d.note.strip())<3:
            raise HTTPException(422,"Check your exception, decision and review note.")
        events.append(dict(created=d.created.isoformat(),event="human_review",detail=d.model_dump(exclude={"created"})))
    return events


@app.post("/api/replay/{action}")
def replay_action(action:Literal["run","review","audit","analysis","ask","csv","pdf","json"],
                  recipe:Recipe, question:local.Question | None=None):
    report=replay(recipe)
    if action=="run":
        return report
    events=history(report,recipe.reviews)
    if action=="review":
        return {"status":"recorded","financial_action":False}
    if action=="audit":
        return events
    if action=="analysis":
        return analyse(report,events)
    if action=="ask":
        if not question:
            raise HTTPException(422,"Enter a question.")
        # A public sandbox must never expose a billable, anonymous model proxy.
        return answer(report,analyse(report,events),question.text,False)
    if action=="csv":
        return local.csv_report(report)
    return local.export_report(report,events,action)
