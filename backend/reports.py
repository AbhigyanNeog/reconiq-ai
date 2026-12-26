"""All financial answers use recorded evidence. Optional remote intent routing only."""
import io
import os
import re
import textwrap
import httpx
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.pagesizes import A4


def money(n):
    return f"INR {n/100:,.2f}"


def answer(report, stats, question, gemini):
    q=question.lower().strip()
    route="Local"
    choices={"duplicate":"duplicate","missing":"missing","late":"delayed","delay":"delayed",
             "mismatch":"amount_mismatch","uncertain":"ambiguous","ambiguous":"ambiguous",
             "urgent":"high","priority":"high","high":"high","forecast":"forecast","short":"shortfall",
             "lower":"shortfall","summary":"summary","report":"summary","exception":"exceptions"}
    key=next((v for word,v in choices.items() if word in q),"")
    row=next((r for r in report["rows"] if r["payment_id"].lower()==q or
              r["payment_id"].lower() in q.split()),None)
    if row:
        return dict(route=route,answer=f'{row["payment_id"]} · {row["reason"]} Expected {money(row["expected"])}, credited {money(row["actual"])}. {row["action"]}',ids=[row["payment_id"]])
    if gemini:
        token=os.getenv("GEMINI_API_KEY")
        model=os.getenv("GEMINI_MODEL","")
        route="Local · Gemini unavailable"
        if token and re.fullmatch(r"[A-Za-z0-9._-]+",model):
            prompt="Classify the question with only one label from "+", ".join(sorted(set(choices.values())))+". Question: "+q
            try:
                res=httpx.post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                    headers={"x-goog-api-key":token},json={"contents":[{"parts":[{"text":prompt}]}]},timeout=8)
                label=res.raise_for_status().json()["candidates"][0]["content"]["parts"][0]["text"].strip()
                if label in choices.values():
                    key,route=label,"Gemini intent · local calculation"
            except (httpx.HTTPError,KeyError,IndexError,ValueError,TypeError,AttributeError):
                pass
    s=report["summary"]
    ids=[]
    if key=="forecast":
        result="Estimated linked credits over the next seven days: "+money(sum(d["amount"] for d in stats["forecast"])) if stats["forecast"] else "At least 28 calendar days of linked credit history are needed."
    elif key=="summary":
        result=f'{s["matched"]} of {s["total"]} records matched. {s["exceptions"]} flagged. Net difference {money(s["difference"])}.'
    elif key=="shortfall":
        result=f'Gross shortfalls {money(stats["shortfall"])} offset by {money(stats["excess"])} in excess credits. Unassigned entries are excluded.'
        ids=[r["payment_id"] for r in report["rows"] if r["difference"]<0]
    elif key:
        limit=re.search(r"(?:above|over|>)\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)",q)
        amount=float(limit[1].replace(",","") or 0)*100 if limit else -1
        cases=[x for x in stats["queue"] if (key in (x["status"],x["priority"],"exceptions")) and x["exposure"]>amount]
        ids=[x["id"] for x in cases]
        result=f'{len(ids)} {key.replace("_"," ")} cases. Absolute discrepancy {money(sum(x["exposure"] for x in cases))}.'
    else:
        result="Ask for a summary, forecast, urgent cases, duplicates above INR 10000, missing credits or a payment ID."
    return dict(route=route,answer=result+(" Showing the first 10." if len(ids)>10 else ""),ids=ids[:10])


def make_pdf(packet):
    output=io.BytesIO()
    pdf=Canvas(output,pagesize=A4)
    pdf.setTitle("Reconiq | Settlement close")
    y=0
    def line(text, heading=False):
        nonlocal y
        for part in textwrap.wrap(str(text),82 if heading else 96):
            if y<46:
                if y: pdf.showPage()
                pdf.setFillColorRGB(.025,.19,.16)
                pdf.rect(0,766,596,76,fill=1,stroke=0)
                pdf.setFillColorRGB(1,1,1)
                pdf.setFont("Helvetica-Bold",16)
                pdf.drawString(36,795,"Reconiq AI    /    Reconciliation report")
                pdf.drawRightString(554,795,str(pdf.getPageNumber()))
                y=737
            pdf.setFillColorRGB(.04,.29,.23)
            pdf.setFont("Helvetica-Bold" if heading else "Courier",11 if heading else 9)
            pdf.drawString(36,y,part)
            y-=20 if heading else 14
    report=packet["report"]
    s=report["summary"]
    line(report["source"].upper()+"   "+report["created"]+"   "+report["run_id"])
    line(f'{s["matched"]}/{s["total"]} matched ({s["matched"]/s["total"]:.2%}) | {s["exceptions"]} exceptions',True)
    line(f'Expected {money(s["expected"])} | Linked {money(s["actual"])} | Gap {money(s["difference"])}')
    line(f'Unassigned credits: {s["orphan_bank"]} | Processing: {s["elapsed_ms"]} ms')
    line("Separate synthetic test | 1,000 payments, seed 99",True)
    m=packet["evaluation"]
    line(f'Link precision {m["link_precision"]:.2%} | Recall {m["link_recall"]:.2%} | Status accuracy {m["status_accuracy"]:.2%}')
    line("Stress test | 1,000 independent synthetic payments, seed 101",True)
    for result in packet["stress"]["results"]:
        line(f'{result["kind"]}: {result["correct"]} correct, {result["wrong"]} false, {result["missed"]} missed, {result["speed"]} records/s')
    line("Exception register | Review does not change the ledger",True)
    for x in packet["analysis"]["queue"]:
        line(f'{x["id"]} | {x["state"]} | {x["status"]} | {money(x["exposure"])} | {x["reason"]}')
    line("Unassigned bank entries",True)
    for b in report["orphan_bank"]:
        line(f'{b["settlement_id"]} | {b["date"]} | {money(b["amount"])}')
    line("Audit history | Raw amounts in paise",True)
    for e in packet["audit"]:
        line(e["created"]+" | "+e["event"]+" | "+str(e["detail"]))
    pdf.save()
    return output.getvalue()
