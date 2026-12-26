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
    def test_guided_cases(self):
        report = self.client.post("/api/demo?records=500&seed=42").json()
        cases = {row["status"]: row for row in report["rows"]}
        for name in ("missing", "delayed", "amount_mismatch", "duplicate", "ambiguous"):
            row = cases[name]
            self.assertEqual(sum(row["settlement_amounts"]), row["actual"])
            self.assertEqual(len(row["settlement_dates"]), len(row["settlement_ids"]))
        duplicate = cases["duplicate"]
        self.assertGreater(len(duplicate["settlement_ids"]), 1)
        path = "/api/runs/" + report["run_id"]
        decision = dict(payment_id=duplicate["payment_id"], decision="escalate", note="   ")
        self.assertEqual(self.client.post(path+"/review", json=decision).status_code, 422)
        self.assertEqual(len(self.client.get(path+"/audit").json()), 1)
        decision["note"] = "Two credits"
        self.assertEqual(self.client.post(path+"/review", json=decision).status_code, 200)
        self.assertEqual(self.client.get(path+"/audit").json()[-1]["detail"], decision)
        self.assertIn("settlement_amounts", self.client.get(path+"/report.csv").text)

    def test_custom_validation(self):
        data,_=generate(50,55)
        self.assertEqual(self.client.post("/api/reconcile",json=data).status_code,200)
        data["payments"].append(data["payments"][0])
        self.assertEqual(self.client.post("/api/reconcile",json=data).status_code,422)
    def test_landing_page(self):
        home = self.client.get("/").text
        self.assertIn('<canvas id="scene"', home)
        self.assertIn('src="/assets/scene.js"', home)
        self.assertIn('href="/dashboard">Open dashboard', home)
        self.assertIn("Reconiq AI matches orders", home)

    def test_dashboard(self):
        for path in ("/", "/dashboard"):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200)
            self.assertIn("text/html", response.headers["content-type"])
            self.assertIn("Reconiq AI", response.text)
            self.assertIn("/assets/app.js", response.text)
            self.assertIn("/assets/style.css", response.text)
        for path in ("/assets/responsive.css", "/assets/simulator.css", "/assets/simulator.js", "/assets/chart.js", "/assets/dashboard.css", "/assets/scene.js", "/assets/app.js", "/assets/style.css", "/app.js", "/style.css"):
            self.assertEqual(self.client.get(path).status_code, 200)
        self.assertEqual(self.client.get("/docs").status_code, 200)

    def test_health_identifies_app(self):
        response = self.client.get("/api/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["service"], "reconiq-ai")
        self.assertEqual(response.json()["dashboard"], "/dashboard")
        self.assertEqual(response.json()["version"], "0.1.1")

    def test_unknown_api_does_not_serve_dashboard(self):
        response = self.client.get("/api/not-a-real-endpoint")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["detail"], "Not Found")
    def test_missing_order(self):
        data,_=generate(50,44)
        oid=data["orders"].pop(0)["order_id"]
        self.assertEqual(next(r for r in reconcile(data)["rows"] if r["order_id"]==oid)["status"],"order_mismatch")
if __name__=="__main__":
    unittest.main()
