import os
import tempfile
import unittest
from fastapi.testclient import TestClient
from backend.dataset import generate
from backend.engine import reconcile, evaluate
from backend import main

class ReconiqTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        main.DB = main.Path(self.temp.name) / "test.sqlite3"
        self.client = TestClient(main.app)
    def tearDown(self):
        self.temp.cleanup()
    def test_evaluation(self):
        m = evaluate(1000,99)
        self.assertGreaterEqual(m["link_precision"],.98)
        self.assertGreaterEqual(m["link_recall"],.90)
    def test_reconciliation_and_audit(self):
        report = self.client.post("/api/demo?records=100").json()
        self.assertEqual(report["summary"]["total"],100)
        self.assertEqual(report["summary"]["matched"]+report["summary"]["exceptions"],100)
        ids = [s for r in report["rows"] for s in r["settlement_ids"]]
        self.assertEqual(len(ids), len(set(ids)))
        row = next(r for r in report["rows"] if r["status"]!="matched")
        run = report["run_id"]
        result = self.client.post(f"/api/runs/{run}/review",json={"payment_id":row["payment_id"],"decision":"escalate","note":"Check source documents"})
        self.assertEqual(result.status_code,200)
        self.assertEqual(len(self.client.get(f"/api/runs/{run}/audit").json()),2)
        self.assertIn("payment_id",self.client.get(f"/api/runs/{run}/report.csv").text)
    def test_custom_validation(self):
        data,_=generate(50,55)
        self.assertEqual(self.client.post("/api/reconcile",json=data).status_code,200)
        data["payments"].append(data["payments"][0])
        self.assertEqual(self.client.post("/api/reconcile",json=data).status_code,422)
    def test_dashboard(self):
        self.assertIn("Reconiq",self.client.get("/").text)
        self.assertEqual(self.client.get("/app.js").status_code,200)
    def test_missing_order(self):
        data,_=generate(50,44)
        oid=data["orders"].pop(0)["order_id"]
        self.assertEqual(next(r for r in reconcile(data)["rows"] if r["order_id"]==oid)["status"],"order_mismatch")
if __name__=="__main__":
    unittest.main()
