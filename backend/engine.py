"""Reference-first matching with supervised ML for ambiguous settlement candidates."""
from collections import defaultdict, Counter
from datetime import date
from time import perf_counter
from functools import lru_cache
from sklearn.linear_model import LogisticRegression
from .dataset import generate

def day(value):
    return date.fromisoformat(value).toordinal()

def expected(p):
    return p["amount"] - p["fee"] - p["refund"]

def features(p, b):
    delta = day(b["date"]) - day(p["date"])
    gap = abs(b["amount"] - expected(p))
    return [int(b["reference"] == p["payment_id"]), int(bool(b["reference"])),
            min(gap / max(expected(p), 1), 2), min(abs(delta - 2), 30),
            int(gap == 0), int(0 <= delta <= 4)]

def candidates(data):
    by_ref, by_day = defaultdict(list), defaultdict(list)
    for b in data["bank"]:
        if b["reference"]:
            by_ref[b["reference"]].append(b)
        else:
            by_day[day(b["date"])].append(b)
    for p in data["payments"]:
        exact = by_ref[p["payment_id"]]
        pool = exact or [b for d in range(day(p["date"]), day(p["date"])+5) for b in by_day[d]
                         if abs(b["amount"] - expected(p)) <= max(500, expected(p)*.03)]
        yield p, pool

@lru_cache(maxsize=1)
def model():
    X, y = [], []
    for seed in (11, 12, 13):
        data, truth = generate(2500, seed)
        for p, pool in candidates(data):
            for b in pool:
                X.append(features(p,b))
                y.append(int(b["settlement_id"] in truth[p["payment_id"]]["settlement_ids"]))
    return LogisticRegression(max_iter=1000, class_weight="balanced", random_state=7).fit(X,y)

def reconcile(data):
    start = perf_counter()
    classifier = model()
    orders = {o["order_id"]: o for o in data["orders"]}
    rows, used = [], set()
    # Exact references take precedence over inferred matches.
    pairs = sorted(candidates(data), key=lambda item: not any(b["reference"] for b in item[1]))
    proposals = defaultdict(list)
    for p, pool in pairs:
        for b in pool:
            if not b["reference"]:
                proposals[b["settlement_id"]].append(p["payment_id"])
    for p, pool in pairs:
        pid = p["payment_id"]
        net = expected(p)
        pool = [b for b in pool if b["settlement_id"] not in used]
        exact = [b for b in pool if b["reference"] == pid]
        confidence = None
        selected = []
        if exact:
            selected = exact
            method = "reference"
        elif pool:
            scores = classifier.predict_proba([features(p,b) for b in pool])[:,1]
            ranked = sorted(zip(scores,pool), key=lambda x: x[0], reverse=True)
            confidence = round(float(ranked[0][0]), 4)
            best = ranked[0][1]
            if confidence >= .85 and (len(ranked)==1 or confidence-ranked[1][0]>=.15) and len(proposals[best["settlement_id"]])==1:
                selected = [best]
            method = "ml" if selected else "review"
        else:
            method = "unmatched"
        used.update(b["settlement_id"] for b in selected)
        actual = sum(b["amount"] for b in selected)
        order = orders.get(p["order_id"])
        if not order or order["amount"] != p["amount"]:
            status, reason = "order_mismatch", "Merchant order is missing or differs from gateway gross amount."
        elif not selected:
            status, reason = ("ambiguous", "Candidate settlement needs manual verification.") if pool else ("missing", "No corresponding settlement found.")
        elif len(selected)>1:
            status, reason = "duplicate", "Multiple bank entries share the payment reference."
        elif actual != net:
            status, reason = "amount_mismatch", "Bank credit differs from gross less recorded fees and refunds."
        elif day(selected[0]["date"])-day(p["date"])>4:
            status, reason = "delayed", "Settlement arrived outside the four-day demo policy."
        else:
            status, reason = "matched", "Bank credit agrees with gateway net and merchant order."
        rows.append(dict(payment_id=pid, order_id=p["order_id"], gross=p["amount"], fee=p["fee"], refund=p["refund"],
                         expected=net, actual=actual, difference=actual-net, status=status, reason=reason,
                         payment_date=p["date"], settlement_ids=[b["settlement_id"] for b in selected],
                         settlement_dates=[b["date"] for b in selected],
                         settlement_amounts=[b["amount"] for b in selected], method=method, confidence=confidence,
                         action="No action" if status=="matched" else "Review source records before approving any adjustment."))
    unmatched = [b for b in data["bank"] if b["settlement_id"] not in used]
    summary = dict(total=len(rows), matched=sum(r["status"]=="matched" for r in rows),
                   exceptions=sum(r["status"]!="matched" for r in rows), orphan_bank=len(unmatched),
                   expected=sum(r["expected"] for r in rows), actual=sum(r["actual"] for r in rows),
                   difference=sum(r["difference"] for r in rows), status_counts=dict(Counter(r["status"] for r in rows)),
                   elapsed_ms=round((perf_counter()-start)*1000,2))
    return dict(summary=summary, rows=rows, orphan_bank=unmatched)

def evaluate(n=1000,seed=99):
    model()  # exclude one-time model training from inference timing
    data, truth = generate(n,seed)
    report = reconcile(data)
    predicted = {(r["payment_id"],s) for r in report["rows"] for s in r["settlement_ids"]}
    actual = {(pid,s) for pid,t in truth.items() for s in t["settlement_ids"]}
    tp = len(predicted & actual)
    precision = tp/len(predicted) if predicted else 0
    recall = tp/len(actual) if actual else 0
    correct = sum(set(r["settlement_ids"])==set(truth[r["payment_id"]]["settlement_ids"]) for r in report["rows"])
    correct_status = sum(r["status"] == ({"refund":"matched","missing_reference":"matched"}.get(truth[r["payment_id"]]["scenario"],truth[r["payment_id"]]["scenario"])) for r in report["rows"])
    return dict(records=n, seed=seed, link_precision=precision, link_recall=recall,
                link_f1=2*precision*recall/(precision+recall) if precision+recall else 0,
                exact_payment_link_accuracy=correct/n, status_accuracy=correct_status/n,
                elapsed_ms=report["summary"]["elapsed_ms"], exceptions=report["summary"]["exceptions"],
                orphan_bank=report["summary"]["orphan_bank"], false_positive_links=len(predicted-actual),
                false_negative_links=len(actual-predicted))

if __name__=="__main__":
    import json
    print(json.dumps(evaluate(),indent=2))
