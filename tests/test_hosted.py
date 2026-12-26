import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from app import app
from backend.dataset import generate


class HostingTest(unittest.TestCase):
    def setUp(self):
        self.client=TestClient(app)
        blocker=patch("backend.main.db",side_effect=AssertionError("Hosted route attempted a SQLite write"))
        blocker.start()
        self.addCleanup(blocker.stop)
        self.recipe=dict(run_id="a"*32,source="synthetic",created="2026-12-26T10:00:00Z")

    def action(self,name,**kwargs):
        res=self.client.post("/api/replay/"+name,json=dict(recipe=self.recipe,**kwargs))
        self.assertEqual(res.status_code,200,res.content[:300])
        return res

    def test_routes(self):
        self.assertEqual(self.client.get("/api/health").json()["storage"],"indexeddb")
        self.assertEqual(self.client.get("/api/runs").status_code,404)
        for url in ("/","/dashboard"):
            self.assertIn('data-hosted="true"',self.client.get(url).text)
        for name in ("hosted.js","responsive.css","app.js","scene.js"):
            self.assertEqual(self.client.get("/assets/"+name).status_code,200)

    def test_review_and_export(self):
        report=self.action("run").json()
        row=next(x for x in report["rows"] if x["status"]=="duplicate")
        self.recipe.update(reviews=[dict(created=self.recipe["created"],payment_id=row["payment_id"],
                                         decision="escalate",note="Two credits")])
        self.action("review")
        self.assertEqual(self.action("audit").json()[-1]["detail"]["note"],"Two credits")
        self.assertTrue(self.action("analysis").json()["queue"])
        self.assertEqual(self.action("ask",question={"text":"summary","gemini":True}).json()["route"],"Local")
        self.assertIn("payment_id",self.action("csv").text)
        self.assertEqual(len(self.action("json").json()["audit"]),2)
        self.assertTrue(self.action("pdf").content.startswith(b"%PDF"))
        self.recipe.pop("reviews")
        self.assertEqual(len(self.action("audit").json()),1)

    def test_grouped_replay(self):
        with self.client.websocket_connect("/api/live?records=100&group=5&rate=35") as ws:
            preview=[]
            for _ in range(2):
                ws.send_text("next")
                preview.extend(ws.receive_json()["items"])
            ws.send_text("save")
            packet=ws.receive_json()
        self.recipe=dict(packet["recipe"],run_id=packet["run_id"])
        rows=self.action("run").json()["rows"]
        self.assertEqual(preview,[{k:r[k] for k in preview[0]} for r in rows])

    def test_import(self):
        self.recipe.update(source="custom",batch=generate(50,72)[0])
        self.assertEqual(self.action("run").json()["summary"]["total"],50)
