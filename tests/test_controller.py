import tempfile
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from backend import main
from backend.controller import investigate, ledger


class ControllerTest(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        db=patch.object(main,"DB",main.Path(folder.name)/"test.db")
        db.start()
        self.addCleanup(db.stop)
        self.client=TestClient(main.app)

    def grouped(self):
        with self.client.websocket_connect("/api/live?records=501&group=10&rate=60") as ws:
            for i in range(11):
                ws.send_text("next")
                result=ws.receive_json()
                self.assertEqual(result["processed"],min(501,50*(i+1)))
            ws.send_text("save")
            return "/api/runs/"+ws.receive_json()["run_id"]

    def test_grouped(self):
        path=self.grouped()
        report=self.client.get(path).json()
        self.assertEqual(report["summary"]["payments"],501)
        self.assertEqual(report["summary"]["total"],51)
        for r in report["rows"]:
            self.assertEqual(r["expected"],r["gross"]-r["fee"]-r["tax"]-r["refund"]-r["debit"])
            self.assertEqual(sum(r["settlement_amounts"]),r["actual"])
        analysis=self.client.get(path+"/analysis").json()
        self.assertGreater(analysis["adjusted"],0)
        self.assertEqual(analysis["adjusted"]+1,len(self.client.get(path+"/audit").json()))
        self.assertEqual(len(analysis["queue"]),report["summary"]["exceptions"])
        self.assertEqual(len(analysis["forecast"]),7)
        self.assertEqual(analysis["excess"]-analysis["shortfall"],report["summary"]["difference"])
        self.assertTrue(self.client.get(path+"/report.pdf").content.startswith(b"%PDF"))
        self.assertEqual(self.client.get(path+"/report.json").json()["report"],report)
        self.assertIn("adjustment_id",self.client.get(path+"/report.csv").text)

    def test_discard(self):
        with self.client.websocket_connect("/api/live") as ws:
            ws.send_text("next")
            self.assertEqual(ws.receive_json()["processed"],50)
            ws.send_text("reset")
        self.assertEqual(self.client.get("/api/runs").json(),[])

    def test_adjustment_requires_exact_evidence(self):
        item=next(x for x in ledger(1000,5,100,4) if x[-1])
        self.assertEqual(investigate(*item)["method"],"verified_adjustment")
        for bad in (dict(item[-1],reference="other"),dict(item[-1],amount=1),None):
            self.assertEqual(investigate(*item[:-1],bad)["status"],"amount_mismatch")

    def test_copilot(self):
        path=self.grouped()
        def ask(text):
            return self.client.post(path+"/ask",json={"text":text}).json()
        self.assertIn("GROUP-00001",ask("GROUP-00001")["answer"])
        self.assertIn("matched",ask("summary")["answer"])
        self.assertTrue(ask("duplicates above INR 10000")["ids"])
        self.assertFalse(ask("duplicates above 999999999")["ids"])
        with patch("backend.reports.httpx.post") as remote:
            ask("forecast")
            remote.assert_not_called()

    def test_stress(self):
        out=self.client.get("/api/benchmark?records=250").json()
        self.assertEqual(len(out["results"]),5)
        self.assertGreater(out["results"][-1]["correct"],out["results"][0]["correct"])
        for result in out["results"]:
            self.assertEqual(sum(result["matrix"].values()),250)
            self.assertGreater(result["speed"],0)
