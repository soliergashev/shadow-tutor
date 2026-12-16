# ruff: noqa: E402 -- isolate storage before importing the application.
import asyncio
import os
import tempfile
import unittest
import uuid
from unittest.mock import AsyncMock, patch

tmp = tempfile.TemporaryDirectory()
os.environ.update(TUTOR_DATA=tmp.name, DEMO_PASSWORD=uuid.uuid4().hex)
from fastapi.testclient import TestClient

import agent
import main
import memory
import worker
from assessment import stats


class Tests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(
            main.app, headers={"X-Password": os.environ["DEMO_PASSWORD"]}
        )

    def test_auth_limits_and_subjects(self):
        c = self.client
        self.assertEqual(TestClient(main.app).get("/api/subjects").status_code, 401)
        path = "/api/subjects/python/documents"
        self.assertEqual(
            c.post(path, json=dict(title="x.pdf", text="x")).status_code, 415
        )
        self.assertEqual(
            c.post(path, json=dict(title="x.txt", text="x" * 20000)).status_code, 413
        )
        with patch.object(worker, "execute", side_effect=RuntimeError):
            body = dict(title="x.md", text="<script>1</script>")
            one = c.post(path, json=body).json()
            two = c.post(path, json=body).json()
            self.assertEqual(one, two)
            doc = c.get(path).json()[0]
            self.assertEqual(doc["state"], "failed")
            self.assertEqual(doc["text"], body["text"])
            self.assertEqual(c.get("/api/subjects/cloud/documents").json(), [])
            self.assertEqual(c.post("/api/subjects/python/review").status_code, 404)

    def test_duplicate_retry(self):
        c = self.client
        path = "/api/questions/images0/attempts"
        body = dict(
            option=0,
            submission_id=str(uuid.uuid4()),
            confidence=80,
            session=str(uuid.uuid4()),
        )
        with patch.object(worker, "execute", side_effect=RuntimeError):
            a = c.post(path, json=body).json()
            self.assertEqual(a, c.post(path, json=body).json())
            self.assertEqual(c.post(path, json=dict(body, option=1)).status_code, 409)
            self.assertEqual(
                c.post(path, json=dict(body, confidence=101)).status_code, 422
            )
            self.assertEqual(
                c.get("/api/attempts/" + a["id"]).json()["state"], "failed"
            )
            self.assertEqual(
                c.post("/api/attempts/" + a["id"] + "/retry").json()["id"], a["id"]
            )

    def test_stats(self):
        def event(q="images1", s=1, right=True):
            return dict(question_id=q, session=s, confidence=90, correct=right)

        self.assertEqual(stats([])["state"], "Unassessed")
        miss = event(right=False)
        self.assertEqual(stats([miss])["state"], "Possible blind spot")
        self.assertEqual(stats([miss, event()])["state"], "Improving")
        self.assertNotEqual(stats([event(), event("images2")])["state"], "Mastered")
        self.assertNotEqual(stats([event(), event(s=2)])["state"], "Mastered")
        self.assertEqual(stats([event(), event("images2", 2)])["state"], "Mastered")
        self.assertEqual(stats([event()] * 3 + [miss] * 3)["gap"], 50)

    def test_isolation(self):
        from types import SimpleNamespace

        hit = SimpleNamespace(
            dataset_name="alex_python_materials", text='Study record {"id":"bad"}'
        )
        with patch.object(memory.cognee, "recall", AsyncMock(return_value=[hit])):
            self.assertFalse(asyncio.run(memory.recall("cloud", "materials", "test")))

    def test_outage(self):
        with patch.object(worker, "execute", side_effect=RuntimeError), patch.object(
            agent, "choose"
        ) as model:
            self.assertEqual(
                self.client.post("/api/subjects/cloud/review").status_code, 503
            )
            model.assert_not_called()

    def test_impact_metrics(self):
        def e(day, concept, correct, conf):
            return dict(id=f"att-{day}", date=f"2026-12-{day:02}", concept=concept,
                        correct=correct, confidence=conf, question="q")

        self.assertEqual(main.impact_metrics([]), dict(attempts=0))
        m = main.impact_metrics([
            e(1, "images", False, 95),   # confident error, fixed two attempts later
            e(2, "images", False, 40),
            e(3, "images", True, 70),
            e(4, "volumes", False, 85),  # confident error, not fixed yet
            e(5, "volumes", True, 90),   # different order check: this one fixes it
            e(6, "containers", True, 60),
        ])
        self.assertEqual((m["attempts"], m["score"], m["wrong"]), (6, 50, 3))
        self.assertEqual((m["confident_errors"], m["confident_share"]), (2, 67))
        self.assertEqual((m["fixed"], m["attempts_to_fix"]), (2, 1.5))
        self.assertEqual(m["gap"], 23)
        self.assertEqual(self.client.get("/api/impact").status_code, 200)

    def test_memory_that_learns(self):
        from types import SimpleNamespace
        import json as js

        def save(key, concept, correct, conf, day):
            ev = dict(id=key, learner="Alex", subject="cloud", concept=concept,
                      question_id=concept + "1", question="q", answer="a",
                      correct=correct, confidence=conf, date=f"2026-11-{day:02}")
            main.db.save(key, "cloud", "event", concept, js.dumps(ev))
            main.db.state(key, "ready")
            return ev

        unsure = save("att-l1", "volumes", False, 40, 1)
        sure = save("att-l2", "volumes", False, 95, 2)
        fixed = save("att-l3", "volumes", True, 70, 3)
        fresh = save("att-l4", "containers", True, 70, 4)
        self.assertFalse(memory.changes_belief(unsure))
        self.assertTrue(memory.changes_belief(sure))
        self.assertTrue(memory.changes_belief(fixed))
        self.assertFalse(memory.changes_belief(fresh))

        async def direct(fn, *args):
            return await fn(*args)

        done = SimpleNamespace(status="completed", error=None,
                               stages=[SimpleNamespace(stage="review_conflicts", status="completed")])
        with patch.object(worker, "execute", side_effect=direct), patch.object(
            memory.cognee, "improve", AsyncMock(return_value=done)
        ) as improve:
            asyncio.run(worker.improve("att-l2"))
            asyncio.run(worker.improve("att-l4"))  # not belief-changing: no call
        improve.assert_called_once_with("alex_cloud_attempts", review_conflicts=True)
        refined = self.client.get("/api/attempts/att-l2").json()["refined"]
        self.assertEqual(refined["status"], "completed")
        self.assertNotIn("refined", self.client.get("/api/attempts/att-l4").json())

        with patch.object(worker, "execute", side_effect=direct), patch.object(
            memory.cognee, "improve", AsyncMock(side_effect=RuntimeError("llm down"))
        ):
            asyncio.run(worker.improve("att-l3"))  # must not raise
        self.assertEqual(self.client.get("/api/attempts/att-l3").json()["refined"]["status"], "failed")
        self.assertEqual(self.client.get("/api/attempts/att-l3").json()["state"], "searchable")

    def test_development_memory_over_mcp(self):
        import mcp_memory

        line = '[graph] Study record {"id": "%s", "text": "We added one worker."}' % memory.CHECKPOINT
        with patch.object(mcp_memory, "call", AsyncMock(return_value="1 memory found\n" + line)) as call:
            body = self.client.get("/api/decision").json()
        self.assertEqual((body["id"], body["via"]), (memory.CHECKPOINT, "Cognee MCP server"))
        tool, args = call.call_args.args
        self.assertEqual((tool, args["datasets"], args["search_type"]), ("recall", "shadow_tutor_development", "CHUNKS"))
        with patch.object(mcp_memory, "call", AsyncMock(side_effect=OSError("down"))):
            self.assertEqual(self.client.get("/api/decision").status_code, 503)

    def test_goal_subject_lessons_and_refine(self):
        import pdf_study as P

        with patch.object(worker, "write", AsyncMock()):
            sid = self.client.post("/api/subjects", json=dict(
                title="Spanish travel", description="Talk in Spanish when travelling",
                level="Beginner", preferences="short, food examples")).json()["id"]
        goal = main.db.get("goal-" + sid)
        self.assertEqual((goal["kind"], goal["state"]), ("goal", "pending"))
        self.assertEqual(self.client.post(f"/api/subjects/{sid}/goal-lesson").status_code, 409)
        main.db.state("goal-" + sid, "ready")
        subj = [x for x in self.client.get("/api/subjects").json() if x["id"] == sid][0]
        self.assertTrue(subj["goal"])
        self.assertEqual(subj["documents"], 0)  # goal record is not shown as a file

        profile = {"goal-" + sid: dict(id="goal-" + sid, type="goal", goal="Talk in Spanish when travelling", level="Beginner", preferences="short, food examples")}
        recalls = {"profile": profile, "pdf_attempts": {}}

        async def fake_execute(fn, subject, kind, query):
            return recalls[kind]

        def lesson(title):
            return P.RichLesson(
                title=title, summary="s", objectives=["Order food"],
                sections=[P.Section(title="A", blocks=[P.Block(type="text", text="Hola.")]),
                          P.Section(title="B", blocks=[P.Block(type="note", text="Por favor.")])],
                recap=["Be polite."],
                quiz=[P.Question(question=f"q{i}", options=[P.Option(text=t) for t in "abcd"], correct=0, explain="e") for i in range(2)],
            )

        gen = AsyncMock(side_effect=[lesson("Ordering food"), lesson("Ordering food, simpler")])
        with patch.object(worker, "execute", side_effect=fake_execute), patch.object(P, "generate_topic", gen), patch.object(worker, "write", AsyncMock()):
            first = self.client.post(f"/api/subjects/{sid}/goal-lesson").json()
            self.assertTrue(first["goal"])
            self.assertEqual(first["sections"][0]["source"]["label"], "")
            ctx = gen.call_args.args[0]
            self.assertEqual((ctx["level"], ctx["preferences"][0]), ("Beginner", "short, food examples"))
            self.client.post(f"/api/lessons/{first['id']}/answers", json=dict(question="q1", option="b", confidence=90))
            refined = self.client.post(f"/api/lessons/{first['id']}/refine", json=dict(feedback="Simpler")).json()
            self.assertEqual((refined["id"], refined["title"], refined["score"]), (first["id"], "Ordering food, simpler", None))
            self.assertIn("Simpler", gen.call_args.args[0]["feedback"])
            pref = main.db.sql("SELECT * FROM entries WHERE subject=? AND kind='preference'", sid)
            self.assertEqual(len(pref), 1)
            recalls["profile"]["pref-x"] = dict(id="pref-x", type="feedback", text="Simpler", date="z")
            prefs = self.client.get(f"/api/subjects/{sid}/preferences").json()
            self.assertEqual((prefs["goal"]["level"], prefs["feedback"][0]["text"]), ("Beginner", "Simpler"))
        with patch.object(worker, "execute", side_effect=RuntimeError("down")):
            self.assertEqual(self.client.post(f"/api/subjects/{sid}/goal-lesson").status_code, 503)

    def test_delete_subject(self):
        with patch.object(worker, "write", AsyncMock()):
            sid = self.client.post("/api/subjects", json=dict(title="To delete", description="Learn X", level="Beginner")).json()["id"]
        main.db.sql("INSERT INTO pdf_lessons VALUES('l-del','goal-%s','{}',NULL)" % sid)
        main.db.sql("INSERT INTO lesson_progress VALUES('l-del','s1')")

        async def direct(fn, *args):
            return await fn(*args)

        self.assertEqual(self.client.delete("/api/subjects/cloud").status_code, 409)
        with patch.object(worker, "execute", side_effect=direct), patch.object(
            memory.cognee, "forget", AsyncMock(side_effect=RuntimeError("store busy"))
        ):
            self.assertEqual(self.client.delete(f"/api/subjects/{sid}").status_code, 503)
        self.assertTrue(main.db.get("goal-" + sid))  # nothing removed after a failed forget

        class DatasetNotFoundError(Exception):
            pass

        async def forget(dataset):
            if dataset.endswith("_pdf_attempts"):
                raise DatasetNotFoundError()  # never created: skipped
            return {}

        with patch.object(worker, "execute", side_effect=direct), patch.object(memory.cognee, "forget", side_effect=forget):
            out = self.client.delete(f"/api/subjects/{sid}").json()
            self.assertIn(f"alex_{sid}_profile", out["forgotten"])
            self.assertNotIn(f"alex_{sid}_pdf_attempts", out["forgotten"])
            self.assertEqual(out["lessons"], 1)
            self.assertEqual(self.client.delete("/api/subjects/python").status_code, 200)
        ids = [x["id"] for x in self.client.get("/api/subjects").json()]
        self.assertNotIn(sid, ids)
        self.assertNotIn("python", ids)
        self.assertIn("cloud", ids)
        self.assertIsNone(main.db.get("goal-" + sid))
        self.assertEqual(main.db.sql("SELECT * FROM pdf_lessons WHERE id='l-del'"), [])
        self.assertEqual(main.db.sql("SELECT * FROM lesson_progress WHERE lesson='l-del'"), [])
        main.db.sql("DELETE FROM hidden_subjects WHERE id='python'")  # other tests use it

    def test_ask_about_a_lesson(self):
        import pdf_study as P

        with patch.object(worker, "write", AsyncMock()):
            sid = self.client.post("/api/subjects", json=dict(title="Ask test", description="Learn Spanish", level="Beginner")).json()["id"]
        lesson = P.RichLesson(
            title="Greetings", summary="s", objectives=["Greet"],
            sections=[P.Section(title="Hola", blocks=[P.Block(type="text", text="Hola means hello."),
                      P.Block(type="check", question="Secret?", options=[P.CheckOption(text="x", correct=True), P.CheckOption(text="y")])]),
                      P.Section(title="Adios", blocks=[P.Block(type="note", text="Adios means goodbye.")])],
            recap=["r"],
            quiz=[P.Question(question=f"q{i}", options=[P.Option(text=t) for t in "abcd"], correct=2, explain="KEY-EXPLAIN") for i in range(2)],
        )
        main.db.sql("INSERT INTO pdf_lessons VALUES('l-ask','goal-%s',?,NULL)" % sid, lesson.model_dump_json())
        profile = {"goal-" + sid: dict(id="goal-" + sid, type="goal", goal="Learn Spanish", level="Beginner", preferences="short")}
        attempts = {"a1": dict(question="q0", answer="a", correct=False, confidence=90, date="1")}

        async def fake(fn, subject, kind, query):
            return {"profile": profile, "pdf_attempts": attempts}[kind]

        ask = AsyncMock(return_value="Hola is hello.")
        with patch.object(worker, "execute", side_effect=fake), patch.object(P, "ask", ask):
            r = self.client.post("/api/lessons/l-ask/ask", json=dict(question="What is hola?", previous=["Learner: hi"])).json()
        self.assertEqual(r["answer"], "Hola is hello.")
        self.assertEqual(r["remembered"], ["your goal and preferences", "1 recent quiz answers"])
        ctx = ask.call_args.args[0]
        self.assertEqual(ctx["learner_memory"]["goal"]["level"], "Beginner")
        dumped = __import__("json").dumps(ctx)
        self.assertNotIn("KEY-EXPLAIN", dumped)  # quiz answer keys never reach the model
        self.assertNotIn("Secret?", dumped)
        with patch.object(worker, "execute", side_effect=RuntimeError("down")):
            self.assertEqual(self.client.post("/api/lessons/l-ask/ask", json=dict(question="x")).status_code, 503)

    def test_prerequisite(self):
        miss = dict(concept="volumes", question_id="volumes1", correct=False)
        action, options, _ = agent.candidates([miss, miss], None)
        self.assertEqual(options, ["containers0"])

    def test_desktop_only(self):
        html = self.client.get("/").text
        self.assertIn("/static/design/js/api.js", html)
        self.assertNotIn("mock-backend", html)
        self.assertEqual(self.client.get("/classic").status_code, 404)  # legacy view removed
        self.assertEqual(self.client.get("/static/app.js").status_code, 404)
        self.assertEqual(
            self.client.get("/static/design/assets/logo-mark.svg").status_code, 200
        )

    def test_new_subject(self):
        path = "/api/subjects"
        data = {"title": "Databases", "description": "Transactions"}
        key = self.client.post(path, json=data).json()["id"]
        saved = next(s for s in self.client.get(path).json() if s["id"] == key)
        self.assertEqual(saved["description"], data["description"])
        self.assertEqual(self.client.get(f"{path}/{key}/documents").json(), [])
        self.assertEqual(
            self.client.post(path, json={"title": "databases"}).status_code, 409
        )

    def test_tutor_requires_recall(self):
        with patch.object(worker, "execute", side_effect=RuntimeError):
            self.assertEqual(
                self.client.post(
                    "/api/tutor", json=dict(concept="images", question="A hint?")
                ).status_code,
                503,
            )

    def test_choices(self):
        for key, (_, choices, correct) in main.BANK.items():
            self.assertEqual(len(set(choices)), 4)
            self.assertIn(correct, range(4))
        body = dict(
            option=4,
            submission_id=str(uuid.uuid4()),
            confidence=80,
            session=str(uuid.uuid4()),
        )
        self.assertEqual(
            self.client.post("/api/questions/images0/attempts", json=body).status_code,
            422,
        )

    def test_pdf_rejections(self):
        from tests.pdf_sample import sample

        path = "/api/subjects/python/pdf?title=notes.pdf"
        headers = {"Content-Type": "application/pdf"}
        self.assertEqual(
            TestClient(main.app)
            .post(path, headers=headers, content=sample())
            .status_code,
            401,
        )
        for data, status in [
            (b"plain", 415),
            (b"%PDF-not valid", 422),
            (sample(False), 422),
            (sample(encrypted=True), 422),
            (b"x" * 5242881, 413),
        ]:
            self.assertEqual(
                self.client.post(path, content=data, headers=headers).status_code,
                status,
            )

    def test_private_pdf_and_grading(self):
        from tests.pdf_sample import sample
        import pdf_study

        path = "/api/subjects/python/pdf"
        raw = sample()
        with patch.object(worker, "write", AsyncMock()):

            def upload():
                return self.client.post(
                    path + "?title=water.pdf",
                    content=raw,
                    headers={"content-type": "application/pdf"},
                ).json()

            doc = upload()
            self.assertEqual(doc["id"], upload()["id"])
            base = path + "/" + doc["id"]
            self.assertEqual(self.client.get(base).content, raw)
            self.assertEqual(
                self.client.get(base.replace("python", "cloud")).status_code, 404
            )
            self.assertEqual(self.client.post(base + "/lesson").status_code, 409)
            main.db.state(doc["id"], "ready")
            with patch.object(worker, "execute", AsyncMock(return_value={})):
                self.assertEqual(self.client.post(base + "/lesson").status_code, 503)
            P = pdf_study
            text = P.Block(type="text", text="Water moves in a loop.")
            lesson = P.RichLesson(
                title="Water",
                summary="The loop.",
                objectives=["Describe the loop"],
                sections=[
                    P.Section(title="Loop", quote="Water cycle notes", blocks=[text]),
                    P.Section(
                        title="Steps",
                        quote="Water cycle notes",
                        blocks=[
                            P.Block(
                                type="cycle",
                                items=[["Evaporate", "Up"], ["Condense", "Cloud"], ["Rain", "Down"]],
                            )
                        ],
                    ),
                ],
                terms=[["Vapor", "Water as gas"]],
                recap=["The Sun drives it."],
                quiz=[
                    P.Question(
                        question="What forms clouds?",
                        options=[P.Option(text=t, slip="No") for t in ("Condensation", "Wind", "Foam", "Rocks")],
                        correct=0,
                        explain="Droplets form clouds.",
                    ),
                    P.Question(
                        question="What drives evaporation?",
                        options=[P.Option(text=t) for t in ("Moon", "Sun", "Wind", "Soil")],
                        correct=1,
                        explain="Sunlight.",
                        section=1,
                    ),
                ],
            )
            with self.assertRaises(ValueError):
                P.Block(type="check", question="x", options=[P.CheckOption(text="a")])
            with patch.object(P, "generate_rich", AsyncMock(return_value=lesson)):
                quiz = self.client.post(base + "/lesson").json()
            self.assertEqual(quiz["status"], "new")
            self.assertEqual(quiz["sections"][1]["blocks"][0]["type"], "cycle")
            self.assertEqual(quiz["sections"][0]["source"]["label"], "Water cycle notes")
            for q in quiz["quiz"]:
                self.assertNotIn("correct", q)
                self.assertEqual([o.keys() for o in q["options"]], [{"id", "text"}] * 4)
            listed = self.client.get("/api/subjects/python/lessons").json()
            self.assertEqual([x["id"] for x in listed], [quiz["id"]])
            self.assertEqual(listed[0]["sourceName"], "water.pdf")
            self.assertEqual(self.client.get("/api/subjects/cloud/lessons").json(), [])
            everywhere = [x for x in self.client.get("/api/lessons").json() if x["subject"] == "python"]
            self.assertEqual([x["id"] for x in everywhere], [quiz["id"]])
            lid = "/api/lessons/" + quiz["id"]
            self.assertEqual(self.client.post(lid + "/progress", json=dict(section="s9")).status_code, 404)
            self.client.post(lid + "/progress", json=dict(section="s1"))
            self.assertEqual(self.client.post(lid + "/progress", json=dict(section="s1")).json()["status"], "reading")
            self.assertEqual(self.client.post(lid + "/progress", json=dict(section="s2")).json()["status"], "quiz")
            wrong = self.client.post(lid + "/answers", json=dict(question="q1", option="b", confidence=90)).json()
            self.assertFalse(wrong["correct"])
            self.assertTrue(wrong["blindSpot"])
            self.assertEqual((wrong["answer"], wrong["slip"]), ("a", "No"))
            self.assertTrue(wrong["attempt"].startswith("att-"))
            self.client.post(lid + "/answers", json=dict(question="q2", option="b", confidence=60))
            done = self.client.post(lid + "/finish").json()
            self.assertEqual((done["status"], done["score"], done["wrong"]), ("done", dict(correct=1, total=2), ["q1"]))
            self.client.post(lid + "/answers", json=dict(question="q1", option="a", confidence=70))
            self.assertEqual([x for x in self.client.get("/api/lessons").json() if x["id"] == quiz["id"]][0]["wrong"], [])
            self.assertEqual(self.client.post(lid + "/answers", json=dict(question="q7", option="a", confidence=1)).status_code, 404)
