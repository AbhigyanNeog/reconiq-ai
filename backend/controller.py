"""Synthetic payout ledger. No banking or payout credentials are used."""
from collections import Counter
from datetime import date, timedelta
from random import Random
from statistics import mean
from time import perf_counter
from .engine import reconcile


def ledger(n, group_size, rate, seed):
    rng = Random(seed)
    start = date(2026, 1, 1)
    for i in range(0, n, group_size):
        key = f"GROUP-{i // group_size + 1:05}"
        day = start + timedelta(days=(i // group_size) % 60)
        lines = []
        for j in range(i, min(i + group_size, n)):
            gross = rng.randint(10000, 2000000)
            fee = (gross * 2 + 50) // 100
            tax = (fee * 18 + 50) // 100
            refund = gross // 2 if rng.random() < .06 else 0
            lines.append(dict(id=f"PAY-{j+1:05}", order=f"ORD-{j+1:05}", gross=gross,
                              fee=fee, tax=tax, refund=refund))
        net = sum(x["gross"]-x["fee"]-x["tax"]-x["refund"] for x in lines)
        issue = rng.choice(["duplicate", "missing", "delayed", "short", "chargeback"]) if rng.randrange(100)<rate else ""
        debit = min(net//2, 100000)
        amount = net - (debit if issue in ("chargeback","short") else 0)
        credits = [dict(settlement_id=f"BANK-{i+1}-{k}", reference=key, amount=amount,
                        date=(day+timedelta(days=7 if issue=="delayed" else 2)).isoformat())
                   for k in range(0 if issue=="missing" else 2 if issue=="duplicate" else 1)]
        adjustment = dict(reference=key, id=f"CB-{i+1}", amount=debit) if issue=="chargeback" else None
        yield key, day.isoformat(), lines, credits, adjustment


def investigate(key, day, lines, credits, adjustment):
    gross, fee, tax, refund = [sum(x[k] for x in lines) for k in ("gross","fee","tax","refund")]
    initial = gross-fee-tax-refund
    # Only an independently referenced debit explaining the entire gap can close it.
    justified = bool(adjustment and adjustment["reference"]==key and len(credits)==1
                     and credits[0]["reference"]==key and 0 < adjustment["amount"] <= initial
                     and credits[0]["amount"] == initial-adjustment["amount"])
    debit = adjustment["amount"] if justified else 0
    order = dict(order_id="BATCH-"+key, date=day, amount=gross)
    payment = dict(order, payment_id=key, fee=fee+tax, refund=refund+debit)
    row = reconcile(dict(orders=[order], payments=[payment], bank=credits), kind="rules")["rows"][0]
    row.update(lines=lines, tax=tax, fee=fee, refund=refund, debit=debit,
               adjustment_id=adjustment["id"] if justified else "", initial_expected=initial)
    if justified and row["status"]=="matched":
        row.update(method="verified_adjustment", reason="Referenced chargeback explains the exact shortfall.",
                   action="Closed in the simulated ledger. No funds moved.")
    return row


def summarise(rows, elapsed):
    counts = Counter(r["status"] for r in rows)
    return dict(rows=rows, orphan_bank=[], summary=dict(
        total=len(rows), matched=counts["matched"], exceptions=len(rows)-counts["matched"],
        payments=sum(len(r["lines"]) for r in rows), orphan_bank=0, status_counts=dict(counts),
        elapsed_ms=round(elapsed*1000,2),
        **{k:sum(r[k] for r in rows) for k in ("expected","actual","difference")}))


def analyse(report, events):
    rows = report["rows"]
    decisions = {e["detail"]["payment_id"]:e["detail"]["decision"] for e in events if e["event"]=="human_review"}
    queue = []
    for r in rows:
        if r["status"]=="matched":
            continue
        decision = decisions.get(r["payment_id"])
        state = {"approve_review":"reviewed", "escalate":"escalated"}.get(decision,"pending")
        exposure = abs(r["difference"])
        queue.append(dict(id=r["payment_id"], state=state, exposure=exposure,
                          status=r["status"], reason=r["reason"], priority="high" if exposure>=1000000 or r["status"]=="duplicate" else "normal"))
    queue.sort(key=lambda x:(x["priority"]!="high",-x["exposure"]))
    # A seven-day seasonal naive estimate over complete calendar days in the credit ledger.
    daily = Counter()
    for row in rows:
        for d,a in zip(row.get("settlement_dates",[]), row.get("settlement_amounts",[])):
            daily[date.fromisoformat(d)] += a
    forecast = []
    if daily and (max(daily)-min(daily)).days >= 27:
        end = max(daily)
        for i in range(1,8):
            target = end+timedelta(days=i)
            observed = [daily[target-timedelta(weeks=w)] for w in range(1,5)]
            forecast.append(dict(date=target.isoformat(), amount=round(mean(observed))))
    return dict(queue=queue, forecast=forecast, verified=sum(r["actual"] for r in rows if r["status"]=="matched"),
                excess=sum(max(r["difference"],0) for r in rows), shortfall=sum(max(-r["difference"],0) for r in rows),
                adjusted=sum(r["method"]=="verified_adjustment" for r in rows),
                methods=dict(Counter(r["method"] for r in rows)))
