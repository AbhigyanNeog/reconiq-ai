"""Reproducible synthetic merchant orders, gateway payments and bank settlements."""
import random
from datetime import date, timedelta

def generate(n=500, seed=42):
    rng = random.Random(seed)
    orders, payments, bank, truth = [], [], [], {}
    start = date(2026, 1, 1)
    scenarios = ["matched", "missing", "duplicate", "amount_mismatch", "delayed", "refund", "missing_reference"]
    weights = [70, 8, 5, 6, 5, 4, 2]
    for i in range(n):
        oid = f"ORD-{i+1:05}"
        pid = f"PAY-{i+1:05}"
        day = start + timedelta(days=rng.randrange(90))
        gross = rng.randrange(10000, 5000000, 100)
        fee = (gross * 236 + 5000) // 10000
        scenario = rng.choices(scenarios, weights)[0]
        refund = gross // 2 if scenario == "refund" else 0
        net = gross - fee - refund
        orders.append(dict(order_id=oid, amount=gross, date=day.isoformat()))
        payments.append(dict(payment_id=pid, order_id=oid, amount=gross, fee=fee, refund=refund, date=day.isoformat()))
        ids = []
        if scenario != "missing":
            settlement_day = day + timedelta(days=8 if scenario == "delayed" else rng.randrange(1, 4))
            actual = net + rng.choice([-1, 1]) * rng.randrange(100, 5000) if scenario == "amount_mismatch" else net
            sid = f"SET-{i+1:05}"
            bank.append(dict(settlement_id=sid, reference="" if scenario == "missing_reference" else pid, amount=actual, date=settlement_day.isoformat()))
            ids.append(sid)
            if scenario == "duplicate":
                dup = sid + "-D"
                bank.append(dict(settlement_id=dup, reference=pid, amount=actual, date=settlement_day.isoformat()))
                ids.append(dup)
        truth[pid] = dict(settlement_ids=ids, scenario=scenario)
    rng.shuffle(bank)
    return dict(orders=orders, payments=payments, bank=bank), truth
